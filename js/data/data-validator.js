export const EXPECTED_FIELDS = Object.freeze([
  "company_number",
  "name",
  "old_name",
  "state",
  "incorporated",
  "status",
  "paid_up_capital_inr",
]);

const EXPECTED_FIELD_SET = new Set(EXPECTED_FIELDS);
const CIN_REGEX = /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(dateStr) {
  if (typeof dateStr !== "string" || !ISO_DATE_REGEX.test(dateStr)) {
    return false;
  }
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  return parsed.toISOString().slice(0, 10) === dateStr;
}

export function validateDataset(records) {
  if (!Array.isArray(records)) {
    return {
      valid: false,
      errors: ["Dataset must be a JSON array of company records."],
      warnings: [],
      report: null,
    };
  }

  const errors = [];
  const warnings = [];

  const cinSeen = new Set();
  const duplicateCins = [];
  const invalidCinFormats = [];
  const missingFields = [];
  const unexpectedFields = [];
  const invalidTypes = [];
  const invalidDates = [];
  const invalidCapital = [];
  const exactDuplicates = [];
  const seenSerialized = new Set();

  const currentNameCounts = new Map();
  const oldNameCounts = new Map();
  const stateCounts = new Map();
  const statusCounts = new Map();

  let blankOldNames = 0;
  let populatedOldNames = 0;
  let minDate = null;
  let maxDate = null;
  let minCapital = null;
  let maxCapital = null;

  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      invalidTypes.push({ index: i, reason: "Record is not a plain object." });
      continue;
    }

    const keys = Object.keys(record);
    const missing = [];
    for (let k = 0; k < EXPECTED_FIELDS.length; k += 1) {
      const field = EXPECTED_FIELDS[k];
      if (!Object.prototype.hasOwnProperty.call(record, field)) {
        missing.push(field);
      }
    }
    const extra = [];
    for (let k = 0; k < keys.length; k += 1) {
      const key = keys[k];
      if (!EXPECTED_FIELD_SET.has(key)) {
        extra.push(key);
      }
    }

    if (missing.length > 0) {
      missingFields.push({
        index: i,
        company_number: record.company_number || null,
        fields: missing,
      });
    }
    if (extra.length > 0) {
      unexpectedFields.push({
        index: i,
        company_number: record.company_number || null,
        fields: extra,
      });
    }

    const serialized =
      extra.length === 0
        ? `${record.company_number}\0${record.name}\0${record.old_name}\0${record.state}\0${record.incorporated}\0${record.status}\0${record.paid_up_capital_inr}`
        : JSON.stringify(record);
    if (seenSerialized.has(serialized)) {
      exactDuplicates.push({
        index: i,
        company_number: record.company_number || null,
      });
    }
    seenSerialized.add(serialized);

    if (
      typeof record.company_number !== "string" ||
      record.company_number.trim() === ""
    ) {
      invalidTypes.push({
        index: i,
        field: "company_number",
        reason: "Must be a non-empty string.",
      });
    } else {
      const cin = record.company_number;
      if (!CIN_REGEX.test(cin)) {
        invalidCinFormats.push({ index: i, company_number: cin });
      }
      if (cinSeen.has(cin)) {
        duplicateCins.push(cin);
      }
      cinSeen.add(cin);
    }

    if (typeof record.name !== "string" || record.name.trim() === "") {
      invalidTypes.push({
        index: i,
        field: "name",
        reason: "Must be a non-empty string.",
      });
    } else {
      const nameKey = record.name.toLowerCase().trim();
      if (!currentNameCounts.has(nameKey)) {
        currentNameCounts.set(nameKey, []);
      }
      currentNameCounts.get(nameKey).push(record.company_number);
    }

    if (typeof record.old_name !== "string") {
      invalidTypes.push({
        index: i,
        field: "old_name",
        reason: "Must be a string (empty string allowed).",
      });
    } else if (record.old_name.trim() === "") {
      blankOldNames += 1;
    } else {
      populatedOldNames += 1;
      const oldKey = record.old_name.toLowerCase().trim();
      if (!oldNameCounts.has(oldKey)) {
        oldNameCounts.set(oldKey, []);
      }
      oldNameCounts.get(oldKey).push(record.company_number);
    }

    if (typeof record.state !== "string" || record.state.trim() === "") {
      invalidTypes.push({
        index: i,
        field: "state",
        reason: "Must be a non-empty string.",
      });
    } else {
      stateCounts.set(record.state, (stateCounts.get(record.state) || 0) + 1);
    }

    if (typeof record.status !== "string" || record.status.trim() === "") {
      invalidTypes.push({
        index: i,
        field: "status",
        reason: "Must be a non-empty string.",
      });
    } else {
      statusCounts.set(
        record.status,
        (statusCounts.get(record.status) || 0) + 1,
      );
    }

    if (!isValidCalendarDate(record.incorporated)) {
      invalidDates.push({
        index: i,
        company_number: record.company_number,
        value: record.incorporated,
      });
    } else {
      if (minDate === null || record.incorporated < minDate) {
        minDate = record.incorporated;
      }
      if (maxDate === null || record.incorporated > maxDate) {
        maxDate = record.incorporated;
      }
    }

    if (
      typeof record.paid_up_capital_inr !== "number" ||
      !Number.isFinite(record.paid_up_capital_inr) ||
      record.paid_up_capital_inr < 0
    ) {
      invalidCapital.push({
        index: i,
        company_number: record.company_number,
        value: record.paid_up_capital_inr,
      });
    } else {
      if (minCapital === null || record.paid_up_capital_inr < minCapital) {
        minCapital = record.paid_up_capital_inr;
      }
      if (maxCapital === null || record.paid_up_capital_inr > maxCapital) {
        maxCapital = record.paid_up_capital_inr;
      }
    }
  }

  if (records.length === 0) {
    errors.push("Dataset is empty.");
  }
  if (duplicateCins.length > 0) {
    errors.push(`Found ${duplicateCins.length} duplicate CIN(s).`);
  }
  if (missingFields.length > 0) {
    errors.push(
      `Found ${missingFields.length} record(s) with missing required fields.`,
    );
  }
  if (unexpectedFields.length > 0) {
    errors.push(
      `Found ${unexpectedFields.length} record(s) with unexpected extra fields.`,
    );
  }
  if (invalidTypes.length > 0) {
    errors.push(`Found ${invalidTypes.length} field type error(s).`);
  }
  if (invalidDates.length > 0) {
    errors.push(`Found ${invalidDates.length} invalid incorporation date(s).`);
  }
  if (invalidCapital.length > 0) {
    errors.push(
      `Found ${invalidCapital.length} invalid paid-up capital value(s).`,
    );
  }
  if (exactDuplicates.length > 0) {
    errors.push(`Found ${exactDuplicates.length} exact duplicate record(s).`);
  }
  if (invalidCinFormats.length > 0) {
    warnings.push(
      `Found ${invalidCinFormats.length} CIN value(s) outside the standard 21-character format.`,
    );
  }

  const repeatedNames = [];
  let recordsWithRepeatedNames = 0;
  for (const [name, cins] of currentNameCounts.entries()) {
    if (cins.length > 1) {
      repeatedNames.push({ name, count: cins.length, company_numbers: cins });
      recordsWithRepeatedNames += cins.length;
    }
  }
  repeatedNames.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const repeatedOldNames = [];
  for (const [oldName, cins] of oldNameCounts.entries()) {
    if (cins.length > 1) {
      repeatedOldNames.push({
        old_name: oldName,
        count: cins.length,
        company_numbers: cins,
      });
    }
  }
  repeatedOldNames.sort(
    (a, b) => b.count - a.count || a.old_name.localeCompare(b.old_name),
  );

  const states = [...stateCounts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([value, count]) => ({ value, count }));

  const statuses = [...statusCounts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([value, count]) => ({ value, count }));

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    report: {
      totalRecords: records.length,
      uniqueCinCount: cinSeen.size,
      duplicateCins,
      invalidCinFormats,
      missingFields,
      unexpectedFields,
      invalidTypes,
      invalidDates,
      invalidCapital,
      exactDuplicates,
      blankOldNames,
      populatedOldNames,
      repeatedNameGroups: repeatedNames.length,
      recordsWithRepeatedNames,
      topRepeatedNames: repeatedNames.slice(0, 10),
      repeatedOldNameGroups: repeatedOldNames.length,
      repeatedOldNames,
      dateRange: { min: minDate, max: maxDate },
      capitalRange: { min: minCapital, max: maxCapital },
      states,
      statuses,
    },
  };
}
