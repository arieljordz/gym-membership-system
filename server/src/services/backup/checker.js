// Checks backup records against the app's own Mongoose schemas, one by one and
// then together (duplicates, relations, counts). The same checks run while a
// backup is made, so a backup that can't be restored is never handed out.
//
// Messages name the line, table and field but never the value: they can end up
// in a log.
import mongoose from "mongoose";
import { ApiError } from "../../utils/ApiError.js";
import { USERS, tableByModel, tableByName } from "./tables.js";

const { ObjectId } = mongoose.mongo;
const BCRYPT_HASH = /^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/;

const numberOf = (v) => {
  if (typeof v === "number") return v;
  return ["Int32", "Double", "Long"].includes(v?._bsontype) ? Number(v.toString()) : NaN;
};

const TYPE_CHECKS = {
  String: (v) => typeof v === "string",
  Number: (v) => Number.isFinite(numberOf(v)),
  Date: (v) => v instanceof Date && !Number.isNaN(v.getTime()),
  Boolean: (v) => typeof v === "boolean",
  ObjectId: (v) => v instanceof ObjectId,
  Mixed: () => true,
};

// Both return what is wrong, or null. `onRef(modelName, id)` is called for
// every link to another record.
const checkValue = (type, value, field, onRef) => {
  if (value === undefined || value === null) return type.isRequired ? `"${field}" is missing` : null;

  if (type.instance === "Array") {
    if (!Array.isArray(value)) return `"${field}" has the wrong type`;
    for (const item of value) {
      const problem = type.schema
        ? checkFields(type.schema, item, `${field}.`, onRef)
        : checkValue(type.embeddedSchemaType, item, field, onRef);
      if (problem) return problem;
    }
    return null;
  }

  const hasType = TYPE_CHECKS[type.instance];
  if (!hasType) throw new Error(`Backups can't check ${type.instance} fields yet (${field})`);
  if (!hasType(value)) return `"${field}" has the wrong type`;
  if (type.enumValues?.length && !type.enumValues.includes(value)) return `"${field}" has an unknown value`;
  const { min, max, ref } = type.options;
  if (type.instance === "Number" && (numberOf(value) < min || numberOf(value) > max)) {
    return `"${field}" is out of range`;
  }
  if (ref) onRef(ref, value);
  return null;
};

const checkFields = (schema, record, prefix, onRef) => {
  if (!record || typeof record !== "object" || Array.isArray(record) || record._bsontype) return "this is not a record";
  for (const [name, type] of Object.entries(schema.paths)) {
    const problem = checkValue(type, record[name], prefix + name, onRef);
    if (problem) return problem;
  }
  return null;
};

/**
 * `kind` is "download" (no admin accounts, no activity log) or "server" (the
 * `backup` command: everything). `admins` are the ids of accounts left out.
 */
export const createChecker = ({ kind, admins = [] }) => {
  const counts = {};
  const ids = {}; // table -> ids in the file
  const owners = {}; // "table.field" -> value of a unique field -> id
  const wanted = {}; // table -> ids that other records refer to
  const adminIds = new Set(admins);

  const add = (tableName, record, where) => {
    const table = tableByName.get(tableName);
    if (!table) throw ApiError.badRequest(`${where}: this app has no such table.`);
    const fail = (problem) => {
      throw ApiError.badRequest(`${where} (${table.label}): ${problem}.`);
    };
    if (table.serverOnly && kind !== "server") fail("this table doesn't belong in a downloaded backup");

    const problem = checkFields(table.schema, record, "", (modelName, id) => {
      const target = tableByModel.get(modelName).name;
      (wanted[target] ||= new Set()).add(String(id));
    });
    if (problem) fail(problem);
    if (record._id === undefined || record._id === null) fail('"_id" is missing');
    for (const field of table.leaveOut) {
      if (field in record) fail(`"${field}" doesn't belong in a backup`);
    }

    const id = String(record._id);
    if (tableName === USERS) {
      if (!BCRYPT_HASH.test(record.password)) fail('"password" is not a password hash');
      if (record.role === "admin") {
        if (kind !== "server") fail("an admin account doesn't belong in a downloaded backup");
        adminIds.add(id);
      }
    }

    const tableIds = (ids[tableName] ||= new Set());
    if (tableIds.has(id)) fail("the same record is there twice");
    tableIds.add(id);
    for (const field of table.uniqueFields) {
      const value = record[field];
      if (value === undefined || value === null) continue;
      const seen = (owners[`${tableName}.${field}`] ||= new Map());
      if (seen.has(String(value))) fail(`another record has the same "${field}"`);
      seen.set(String(value), id);
    }
    counts[tableName] = (counts[tableName] || 0) + 1;
  };

  // Links to records that aren't there, per table. Admin accounts left out of
  // the backup don't count.
  const missing = () => {
    const result = {};
    for (const [tableName, refs] of Object.entries(wanted)) {
      const gone = [...refs].filter(
        (id) => !ids[tableName]?.has(id) && !(tableName === USERS && adminIds.has(id))
      );
      if (gone.length) result[tableName] = gone;
    }
    return result;
  };

  return {
    add,
    missing,
    counts,
    adminIds,
    /** The id of the record with this value in a unique field, if any. */
    ownerOf: (tableName, field, value) => owners[`${tableName}.${field}`]?.get(String(value)),
  };
};
