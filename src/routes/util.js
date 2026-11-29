'use strict';

const { ValidationError } = require('../scoring');

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Invalid id.');
  return id;
}

function optionalText(value, { max = 500, field = 'Text' } = {}) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  if (text.length > max) throw new ValidationError(`${field} is too long (max ${max} characters).`);
  return text;
}

function requiredText(value, { max = 200, field = 'Text' } = {}) {
  const text = optionalText(value, { max, field });
  if (!text) throw new ValidationError(`${field} is required.`);
  return text;
}

function optionalDate(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new ValidationError('Invalid date.');
  return d.toISOString();
}

function optionalBool(value) {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new ValidationError('Expected true or false.');
  return value;
}

module.exports = { parseId, optionalText, requiredText, optionalDate, optionalBool };
