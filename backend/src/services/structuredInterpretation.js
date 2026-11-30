/** Adapt optional PATCH fields to strict structured output: absent values become null. */
export function strictSchema(schema, optional = false) {
  const out = { ...schema };
  if (schema.type === 'object') {
    out.additionalProperties = false;
    out.required = Object.keys(schema.properties);
    out.properties = Object.fromEntries(Object.entries(schema.properties)
      .map(([key, value]) => [key, strictSchema(value, !(schema.required || []).includes(key))]));
  }
  if (schema.type === 'array') out.items = strictSchema(schema.items);
  if (optional) {
    out.type = [...new Set([...(Array.isArray(out.type) ? out.type : [out.type]), 'null'])];
    if (out.enum && !out.enum.includes(null)) out.enum = [...out.enum, null];
  }
  return out;
}

/** Validate provider output before it can reach the billing/session merge. */
export function matchesSchema(value, schema) {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (!types.includes(type) && !(type === 'number' && Number.isInteger(value) && types.includes('integer'))) return false;
  if (type === 'number' && !Number.isFinite(value)) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  if (type === 'array') return value.every((item) => matchesSchema(item, schema.items));
  if (type === 'object') {
    return schema.required.every((key) => Object.hasOwn(value, key))
      && Object.keys(value).every((key) => Object.hasOwn(schema.properties, key) && matchesSchema(value[key], schema.properties[key]));
  }
  return true;
}

export function omitNulls(value) {
  if (Array.isArray(value)) return value.map(omitNulls);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null).map(([k, v]) => [k, omitNulls(v)]));
  }
  return value;
}
