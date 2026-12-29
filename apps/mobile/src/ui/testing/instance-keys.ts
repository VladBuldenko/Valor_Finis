// Opaque, stable keys for repeated components (list rows, widgets, picker options).
//
// Goal: automation can address "the row for this entity" without the identifier
// showing the entity. A key is a hash of the ordered tuple
// (session salt, kind, entity id, placement), so within one JS runtime it is:
//   - the same across rerenders, language changes, sorting, filtering and pagination;
//   - different for two placements of the same entity;
//   - not the raw database id, an index, a name, an amount or a value generated
//     during render.
// The salt is chosen once per app launch, so keys differ between launches.
//
// LIMITS. The hash is 53-bit and non-cryptographic: distinct tuples have distinct
// inputs (JSON serialization), but two hashes CAN still collide, and a key is not
// encryption, a credential or a security boundary. Without a platform CSPRNG the
// salt comes from Math.random and is predictable. Never pass a financial value,
// name or token as an input.
import { TestIdError, type InstanceKey } from "./test-id-rules.ts";

// cyrb53: 53-bit non-cryptographic string hash (public domain).
function cyrb53(input: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;

  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);

    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }

  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export type InstanceKeys = {
  // kind: a short static noun ("expense_row"); entityId: a stable record id;
  // placement: only to tell apart two visible placements of the same entity.
  keyFor(kind: string, entityId: string, placement?: string): InstanceKey;
};

export function createInstanceKeys(salt: string): InstanceKeys {
  if (salt.length < 4) {
    throw new RangeError("instance key salt must be at least 4 characters");
  }

  return {
    keyFor(kind, entityId, placement = "") {
      if (!/^[a-z][a-z0-9_]*$/.test(kind)) {
        throw new RangeError("instance key kind must be a lowercase snake_case noun");
      }

      if (typeof entityId !== "string" || typeof placement !== "string") {
        throw new TestIdError("invalid_instance_key");
      }

      // An ordered tuple, never a delimiter join: ("a|b","c") and ("a","b|c")
      // must not serialize to the same input.
      const input = JSON.stringify([salt, kind, entityId, placement]);

      return `k${cyrb53(input).toString(36).padStart(10, "0")}` as InstanceKey;
    },
  };
}

// A new random salt for one app launch. `random` is injected so tests are
// deterministic; the default uses the platform CSPRNG when present.
export function createSessionSalt(random: () => Uint8Array = defaultRandomBytes): string {
  return Array.from(random(), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function defaultRandomBytes(): Uint8Array {
  const bytes = new Uint8Array(8);
  const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;

  if (cryptoApi?.getRandomValues) {
    return cryptoApi.getRandomValues(bytes);
  }

  // Last resort for runtimes without a CSPRNG: still opaque, but predictable.
  return bytes.map(() => Math.floor(Math.random() * 256));
}
