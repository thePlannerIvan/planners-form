// Zero-dependency deterministic PRNG + shrinker for property-based tests.
// Reproduce any failure with PROP_SEED=<seed> node --test ...

export function defaultSeed() {
  const raw = process.env.PROP_SEED;
  if (raw !== undefined && raw.trim() !== '') {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) return parsed >>> 0;
  }
  return 0x5eed1234;
}

/** Mulberry32 deterministic PRNG returning floats in [0, 1). */
export function createRng(seed = defaultSeed()) {
  let state = seed >>> 0;
  return {
    seed: state,
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min, max) {
      if (max < min) throw new RangeError(`invalid range [${min}, ${max}]`);
      return min + Math.floor(this.next() * (max - min + 1));
    },
    pick(items) {
      if (!items.length) throw new RangeError('cannot pick from empty list');
      return items[this.int(0, items.length - 1)];
    },
    bool(probability = 0.5) {
      return this.next() < probability;
    },
  };
}

function shrinkInt(value, min = 0) {
  const out = [];
  if (value === min) return out;
  out.push(min);
  let cur = value;
  while (true) {
    const next = Math.trunc((cur + min) / 2);
    if (next === cur || next === min) break;
    out.push(next);
    cur = next;
  }
  if (value > min + 1) out.push(value - 1);
  if (value < min - 1) out.push(value + 1);
  return [...new Set(out)];
}

function shrinkString(value, minLen = 0) {
  const out = [];
  if (value.length <= minLen) return out;
  const half = Math.max(minLen, Math.floor(value.length / 2));
  if (half < value.length) {
    out.push(value.slice(0, half));
    out.push(value.slice(value.length - half));
  }
  if (value.length - 1 >= minLen) {
    out.push(value.slice(0, -1));
    out.push(value.slice(1));
  }
  return [...new Set(out)];
}

function shrinkArray(items, shrinkItem, minLen = 0) {
  const out = [];
  if (items.length > minLen) {
    const half = Math.max(minLen, Math.floor(items.length / 2));
    if (half < items.length) {
      out.push(items.slice(0, half));
      out.push(items.slice(items.length - half));
    }
    for (let i = 0; i < items.length; i += 1) {
      out.push([...items.slice(0, i), ...items.slice(i + 1)]);
    }
  }
  if (shrinkItem) {
    for (let i = 0; i < items.length; i += 1) {
      for (const candidate of shrinkItem(items[i])) {
        const copy = items.slice();
        copy[i] = candidate;
        out.push(copy);
      }
    }
  }
  return out;
}

export const gen = {
  int(min, max) {
    return {
      sample: rng => rng.int(min, max),
      shrink: v => shrinkInt(v, min),
    };
  },
  bool(probability = 0.5) {
    return {
      sample: rng => rng.bool(probability),
      shrink: v => (v ? [false] : []),
    };
  },
  oneOf(items) {
    return {
      sample: rng => rng.pick(items),
      shrink: v => (items.length > 0 && v !== items[0] ? [items[0]] : []),
    };
  },
  string(alphabet, { min = 1, max = 24 } = {}) {
    const chars = Array.from(alphabet);
    return {
      sample(rng) {
        const len = rng.int(min, max);
        let out = '';
        for (let i = 0; i < len; i += 1) out += rng.pick(chars);
        return out;
      },
      shrink: v => shrinkString(v, min),
    };
  },
  array(itemGen, { min = 0, max = 8 } = {}) {
    return {
      sample(rng) {
        const len = rng.int(min, max);
        const out = [];
        for (let i = 0; i < len; i += 1) out.push(itemGen.sample(rng));
        return out;
      },
      shrink: arr => shrinkArray(arr, itemGen.shrink, min),
    };
  },
  record(shape) {
    const keys = Object.keys(shape);
    return {
      sample(rng) {
        const out = {};
        for (const key of keys) out[key] = shape[key].sample(rng);
        return out;
      },
      shrink(obj) {
        const out = [];
        for (const key of keys) {
          const shrinkFn = shape[key].shrink;
          if (!shrinkFn) continue;
          for (const candidate of shrinkFn(obj[key])) {
            out.push({ ...obj, [key]: candidate });
          }
        }
        return out;
      },
    };
  },
  map(baseGen, fn) {
    return {
      sample: rng => fn(baseGen.sample(rng)),
      shrink: () => [],
    };
  },
};

function runCheck(predicate, value) {
  try {
    const res = predicate(value);
    if (res === false) return { ok: false, error: new Error('property returned false') };
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

async function runCheckAsync(predicate, value) {
  try {
    const res = await predicate(value);
    if (res === false) return { ok: false, error: new Error('property returned false') };
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

/** Run a synchronous property across deterministic samples and shrink any counterexample. */
export function forAll(generator, predicate, { runs = 100, seed = defaultSeed(), maxShrinks = 120 } = {}) {
  const rng = createRng(seed);
  for (let i = 0; i < runs; i += 1) {
    const sample = generator.sample(rng);
    const initial = runCheck(predicate, sample);
    if (initial.ok) continue;
    let smallest = sample;
    let lastError = initial.error;
    let steps = 0;
    while (steps < maxShrinks && generator.shrink) {
      let shrunk = false;
      for (const candidate of generator.shrink(smallest)) {
        steps += 1;
        const result = runCheck(predicate, candidate);
        if (!result.ok) {
          smallest = candidate;
          lastError = result.error;
          shrunk = true;
          break;
        }
        if (steps >= maxShrinks) break;
      }
      if (!shrunk) break;
    }
    const err = new Error(
      `Property failed after ${i + 1} run(s) (seed=${seed}, shrinks=${steps})\n` +
      `Counterexample: ${JSON.stringify(smallest)}\n` +
      `Cause: ${lastError?.message ?? lastError}`,
    );
    err.cause = lastError;
    throw err;
  }
}

/** Run an async property across deterministic samples and shrink any counterexample. */
export async function forAllAsync(generator, predicate, { runs = 30, seed = defaultSeed(), maxShrinks = 40 } = {}) {
  const rng = createRng(seed);
  for (let i = 0; i < runs; i += 1) {
    const sample = generator.sample(rng);
    const initial = await runCheckAsync(predicate, sample);
    if (initial.ok) continue;
    let smallest = sample;
    let lastError = initial.error;
    let steps = 0;
    while (steps < maxShrinks && generator.shrink) {
      let shrunk = false;
      for (const candidate of generator.shrink(smallest)) {
        steps += 1;
        const result = await runCheckAsync(predicate, candidate);
        if (!result.ok) {
          smallest = candidate;
          lastError = result.error;
          shrunk = true;
          break;
        }
        if (steps >= maxShrinks) break;
      }
      if (!shrunk) break;
    }
    const err = new Error(
      `Async property failed after ${i + 1} run(s) (seed=${seed}, shrinks=${steps})\n` +
      `Counterexample: ${JSON.stringify(smallest)}\n` +
      `Cause: ${lastError?.message ?? lastError}`,
    );
    err.cause = lastError;
    throw err;
  }
}
