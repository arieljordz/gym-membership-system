import { ApiError } from "./ApiError.js";

// All helpers work in the app's local time zone (see APP_TIMEZONE in config/env.js).

export const startOfDay = (d = new Date()) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

export const endOfDay = (d = new Date()) => {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
};

// "YYYY-MM-DD" for the local calendar day of `d`.
export const dateKey = (d = new Date()) => {
  const x = new Date(d);
  const mm = String(x.getMonth() + 1).padStart(2, "0");
  const dd = String(x.getDate()).padStart(2, "0");
  return `${x.getFullYear()}-${mm}-${dd}`;
};

// Parses a query-string date. A plain "YYYY-MM-DD" is read as a *local* calendar
// day; JavaScript's Date would otherwise read it as UTC midnight (8 AM in Manila).
// Throws a 400 for anything unparseable.
export const parseQueryDate = (value, name = "date") => {
  const s = String(value).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s);
  if (Number.isNaN(d.getTime())) throw ApiError.badRequest(`Invalid ${name}: "${s}"`);
  return d;
};

// Builds a Mongo range filter `{ [field]: { $gte, $lte } }` from ?dateFrom=&dateTo=,
// covering whole local days at both ends. Returns {} when neither is given.
export const dateRangeFilter = ({ dateFrom, dateTo } = {}, field) => {
  if (!dateFrom && !dateTo) return {};
  const range = {};
  if (dateFrom) range.$gte = startOfDay(parseQueryDate(dateFrom, "dateFrom"));
  if (dateTo) range.$lte = endOfDay(parseQueryDate(dateTo, "dateTo"));
  if (range.$gte && range.$lte && range.$gte > range.$lte) {
    throw ApiError.badRequest("dateFrom must be on or before dateTo");
  }
  return { [field]: range };
};
