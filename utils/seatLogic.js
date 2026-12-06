const { getStatus } = require('./dates');

const LEGACY_SLOTS = {
  'Full Day': { start: 0, duration: 24 },
  Morning: { start: 6, duration: 12 },
  Evening: { start: 18, duration: 12 },
};

const pad = (n) => String(n).padStart(2, '0');
const hoursOf = (start, duration) =>
  Array.from({ length: duration }, (_, i) => (start + i) % 24);
const slotKeysFor = (start, duration) => hoursOf(start, duration).map((h) => `h${h}`);
const rangeLabel = (start, duration) =>
  duration >= 24 ? '24 hours (Full Day)' : `${pad(start)}:00-${pad((start + duration) % 24)}:00`;

function resolveSlot(s) {
  if (Number.isInteger(s.start_hour) && Number.isInteger(s.duration_hours)) {
    return { start: s.start_hour, duration: s.duration_hours };
  }
  const l = LEGACY_SLOTS[s.shift];
  return l ? { start: l.start, duration: l.duration } : { start: 0, duration: 24 };
}

function decorate(s) {
  if (!s) return null;
  const { start, duration } = resolveSlot(s);
  const { status: colorStatus, days_left } = getStatus(s.expiry_date);
  return {
    _id: s._id,
    seat_id: s.seat_id,
    seat_number: s.seat_number,
    name: s.name,
    phone: s.phone,
    is_demo: !!s.is_demo,
    shift: s.shift,
    start_hour: start,
    duration_hours: duration,
    plan_months: s.plan_months || 1,
    fee_amount: s.fee_amount,
    join_date: s.join_date,
    expiry_date: s.expiry_date,
    status: s.status,
    color_status: colorStatus,
    days_left,
  };
}

function occupiedSet(students) {
  const set = new Set();
  students.forEach((s) => {
    const { start, duration } = resolveSlot(s);
    hoursOf(start, duration).forEach((h) => set.add(h));
  });
  return set;
}

const hasFreeTime = (students) => occupiedSet(students).size < 24;

function findConflicts(students, start, duration) {
  const want = new Set(hoursOf(start, duration));
  return students
    .filter((s) => {
      const slot = resolveSlot(s);
      return hoursOf(slot.start, slot.duration).some((h) => want.has(h));
    })
    .map(decorate);
}

function buildSeatView(seat, activeStudents) {
  const list = activeStudents.map(decorate).sort((a, b) => a.start_hour - b.start_hour);
  const hours = new Array(24).fill(null);
  list.forEach((s) => {
    hoursOf(s.start_hour, s.duration_hours).forEach((h) => {
      hours[h] = { student_id: String(s._id), color_status: s.color_status, is_demo: s.is_demo };
    });
  });
  const free_hours = hours.filter((h) => !h).length;

  return {
    _id: seat._id,
    seat_number: seat.seat_number,
    students: list,
    hours,
    free_hours,
    is_empty: list.length === 0,
    is_fully_occupied: free_hours === 0,
    has_expiring: list.some((s) => s.color_status === 'expiring'),
    has_expired: list.some((s) => s.color_status === 'expired'),
    has_demo: list.some((s) => s.is_demo),
  };
}

module.exports = {
  LEGACY_SLOTS,
  hoursOf,
  slotKeysFor,
  rangeLabel,
  resolveSlot,
  decorate,
  hasFreeTime,
  findConflicts,
  buildSeatView,
};
