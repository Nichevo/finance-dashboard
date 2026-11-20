import { describe, expect, it } from 'vitest';
import { taskWhen, type TaskDef } from '../config/appConfig';
import { nextTaskDate, taskDate, taskPeriod } from './status';

const task = (every: TaskDef['every'], value: string): TaskDef => ({ key: 'k', label: 'k', every, notes: '', ...taskWhen(value, every) });

describe('reminders on a day of the month', () => {
  it('reads the day and months from Value', () => {
    expect(taskWhen('21', 'monthly')).toEqual({ months: [], day: 21 });
    expect(taskWhen('day 1', 'monthly')).toEqual({ months: [], day: 1 });
    expect(taskWhen('Apr 21st', 'yearly')).toEqual({ months: [4], day: 21 });
    expect(taskWhen('4, 10', 'yearly')).toEqual({ months: [4, 10], day: null });
    expect(taskWhen('', 'monthly')).toEqual({ months: [], day: null });
    expect(taskWhen('40', 'monthly')).toEqual({ months: [], day: null });
  });
  it('is open from its day until ticked, then moves to the next due date', () => {
    const t = task('monthly', '21');
    expect(taskPeriod(t, new Date(2026, 10, 20))).toEqual({ year: 2026, month: 10 });
    expect(taskPeriod(t, new Date(2026, 10, 21, 9))).toEqual({ year: 2026, month: 11 });
    expect(nextTaskDate(t, new Date(2026, 10, 21))).toEqual(new Date(2026, 11, 21));
    expect(taskPeriod(task('monthly', '1'), new Date(2026, 0, 1))).toEqual({ year: 2026, month: 1 });
  });
  it('handles short months and yearly days', () => {
    expect(taskDate(task('monthly', '31'), { year: 2026, month: 2 })).toEqual(new Date(2026, 1, 28));
    const fif = task('yearly', 'Apr 1st');
    expect(taskPeriod(fif, new Date(2026, 2, 31))).toEqual({ year: 2025, month: 4 });
    expect(taskPeriod(fif, new Date(2026, 3, 1))).toEqual({ year: 2026, month: 4 });
  });
  it('keeps the old behaviour without a day', () => {
    expect(taskPeriod(task('monthly', ''), new Date(2026, 10, 5))).toEqual({ year: 2026, month: 10 });
    expect(taskPeriod(task('quarterly', ''), new Date(2026, 11, 5))).toBeNull();
  });
});
