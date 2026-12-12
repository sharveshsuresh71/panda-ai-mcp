// Minimal JSON-schema-style validator for tool inputs. Strict: unknown fields
// are rejected when additionalProperties is false, and defaults are applied.

export class ValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; }
}

// Errors thrown from tool handlers that are safe to show to the caller.
export class ToolError extends Error {
  constructor(message) { super(message); this.name = 'ToolError'; this.expose = true; }
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function validateArgs(schema, value, path = 'arguments') {
  if (schema.type === 'object') {
    if (!isPlainObject(value)) throw new ValidationError(`${path} must be an object`);
    const props = schema.properties ?? {};
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(props, key)) throw new ValidationError(`${path}: unknown field "${key}"`);
      }
    }
    for (const key of schema.required ?? []) {
      if (value[key] === undefined) throw new ValidationError(`${path}.${key} is required`);
    }
    const out = {};
    for (const [key, sub] of Object.entries(props)) {
      const v = value[key];
      if (v === undefined) {
        if (sub.default !== undefined) out[key] = sub.default;
        continue;
      }
      out[key] = validateArgs(sub, v, `${path}.${key}`);
    }
    return out;
  }

  let v = value;
  switch (schema.type) {
    case 'string':
      if (typeof v !== 'string') throw new ValidationError(`${path} must be a string`);
      v = v.trim();
      if (schema.minLength !== undefined && v.length < schema.minLength) throw new ValidationError(`${path} must be at least ${schema.minLength} characters`);
      if (schema.maxLength !== undefined && v.length > schema.maxLength) throw new ValidationError(`${path} must be at most ${schema.maxLength} characters`);
      break;
    case 'number':
    case 'integer':
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new ValidationError(`${path} must be a number`);
      if (schema.type === 'integer' && !Number.isInteger(v)) throw new ValidationError(`${path} must be an integer`);
      if (schema.minimum !== undefined && v < schema.minimum) throw new ValidationError(`${path} must be >= ${schema.minimum}`);
      if (schema.maximum !== undefined && v > schema.maximum) throw new ValidationError(`${path} must be <= ${schema.maximum}`);
      break;
    case 'boolean':
      if (typeof v !== 'boolean') throw new ValidationError(`${path} must be a boolean`);
      break;
    case 'array': {
      if (!Array.isArray(v)) throw new ValidationError(`${path} must be an array`);
      if (schema.minItems !== undefined && v.length < schema.minItems) throw new ValidationError(`${path} needs at least ${schema.minItems} items`);
      if (schema.maxItems !== undefined && v.length > schema.maxItems) throw new ValidationError(`${path} allows at most ${schema.maxItems} items`);
      if (schema.items) return v.map((item, i) => validateArgs(schema.items, item, `${path}[${i}]`));
      return v;
    }
    default:
      throw new Error(`unsupported schema type: ${schema.type}`);
  }
  if (schema.enum && !schema.enum.includes(v)) throw new ValidationError(`${path} must be one of: ${schema.enum.join(', ')}`);
  return v;
}
