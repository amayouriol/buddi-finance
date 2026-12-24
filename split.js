// How one shared expense is divided between people. Pure calculation, no screen and no database: the form, the voice draft and the tests all use it.
// Money is counted in whole cents so the parts always add up to the total, never a cent more or less.
(function (root) {
  const MODES = ['equal', 'exact', 'percent', 'shares', 'fixed'];
  const toCents = value => Math.round(Number(value) * 100);
  const filled = value => value !== '' && value !== null && value !== undefined && Number.isFinite(Number(value));

  // Splits `cents` between people in proportion to `weights`; the cents that do not divide evenly go to the largest remainders.
  function byWeight(cents, weights) {
    const sum = weights.reduce((total, weight) => total + weight, 0);
    const parts = weights.map(weight => Math.floor(cents * weight / sum + 1e-9));
    let left = cents - parts.reduce((total, part) => total + part, 0);
    const order = weights.map((weight, index) => ({ index, rest: cents * weight / sum - parts[index] })).sort((a, b) => b.rest - a.rest || a.index - b.index);
    for (let i = 0; left > 0; i = (i + 1) % order.length) { parts[order[i].index] += 1; left -= 1; }
    return parts;
  }

  // rows: [{ name, value, joins }]. `value` is the amount, percentage or number of parts, depending on the mode; `joins` marks who shares what is left in "fixed" mode.
  function compute({ mode, total, rows }) {
    const fail = (error, extra = {}) => ({ ok:false, error, cents:rows.map(() => 0), ...extra });
    if (!MODES.includes(mode)) return fail('Choose how to split it.');
    const all = toCents(total);
    if (!(all > 0)) return fail('Enter the total first.');
    if (rows.length < 2) return fail('Add at least one other person.');
    const names = rows.map(row => row.name);
    let cents;

    if (mode === 'equal') {
      cents = byWeight(all, rows.map(() => 1));
    } else if (mode === 'exact') {
      const missing = rows.filter(row => !(Number(row.value) > 0));
      if (missing.length) return fail(missing.map(row => row.name).join(', ') + (missing.length > 1 ? ' need an amount.' : ' needs an amount.'));
      cents = rows.map(row => toCents(row.value));
      const diff = all - cents.reduce((sum, part) => sum + part, 0);
      if (diff !== 0) return fail(diff > 0 ? 'Still ' + (diff / 100).toFixed(2) + ' to assign.' : 'Over by ' + (-diff / 100).toFixed(2) + '.', { cents, difference:diff / 100 });
    } else if (mode === 'percent') {
      const missing = rows.filter(row => !(Number(row.value) > 0));
      if (missing.length) return fail(missing.map(row => row.name).join(', ') + (missing.length > 1 ? ' need a percentage.' : ' needs a percentage.'));
      const sum = rows.reduce((total, row) => total + Number(row.value), 0);
      if (Math.abs(sum - 100) > 0.005) return fail(sum < 100 ? 'The percentages add up to ' + +sum.toFixed(2) + '%. They need to reach 100%.' : 'The percentages add up to ' + +sum.toFixed(2) + '%, over 100%.', { difference:100 - sum });
      cents = byWeight(all, rows.map(row => Number(row.value)));
    } else if (mode === 'shares') {
      const missing = rows.filter(row => !(Number(row.value) > 0));
      if (missing.length) return fail(missing.map(row => row.name).join(', ') + ' need a number of parts, such as 1 or 2.');
      cents = byWeight(all, rows.map(row => Number(row.value)));
    } else {
      const fixed = rows.map(row => filled(row.value) && Number(row.value) > 0 ? toCents(row.value) : 0);
      const fixedTotal = fixed.reduce((sum, part) => sum + part, 0);
      const rest = all - fixedTotal;
      const joiners = rows.map((row, index) => row.joins ? index : -1).filter(index => index >= 0);
      if (rest < 0) return fail('The fixed amounts add up to more than the total, by ' + (-rest / 100).toFixed(2) + '.', { difference:rest / 100 });
      if (rest > 0 && !joiners.length) return fail((rest / 100).toFixed(2) + ' is left over. Choose who shares the rest.', { question:'rest', difference:rest / 100 });
      cents = fixed.slice();
      if (rest > 0) byWeight(rest, joiners.map(() => 1)).forEach((part, i) => { cents[joiners[i]] += part; });
    }

    const none = cents.map((part, index) => part > 0 ? -1 : index).filter(index => index >= 0);
    if (none.length) return fail(none.map(index => names[index]).join(', ') + (none.length > 1 ? ' get nothing. Give each a part, or take them out.' : ' gets nothing. Give a part, or take them out.'), { cents });
    if (cents.reduce((sum, part) => sum + part, 0) !== all) return fail('The parts do not add up to the total.', { cents });
    return { ok:true, cents, amounts:cents.map(part => part / 100) };
  }

  root.BuddiSplit = { MODES, compute, byWeight };
  if (typeof module !== 'undefined') module.exports = root.BuddiSplit;
})(typeof window !== 'undefined' ? window : globalThis);
