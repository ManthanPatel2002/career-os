import { describe, expect, it } from 'vitest';
import { budgetIn, durationIn } from './leads';

describe('hiring post facts', () => {
  it.each([
    ['Budget ₹60-80k fixed, start now.', '₹60-80k fixed'],
    ['We pay ₹1,500/hr.', '₹1,500/hr'],
    ['Around $2,000 to $3,000 per month', '$2,000 to $3,000 per month'],
    ['Rs. 45000 for the job', 'Rs. 45000'],
    ['No budget named here, 5 screens.', null],
    ['Uses cars 2000 times', null],
  ])('money in %j', (t, x) => expect(budgetIn(t)).toBe(x));
  it.each([
    ['About 3–4 weeks of work', '3–4 weeks'],
    ['20 hours per week', '20 hours per week'],
    ['Needs 3 months experience. Work takes 2 weeks.', '2 weeks'],
    ['Posted 2 hours ago', null],
    ['Please reply within 24 hours. The work is 10 days.', '10 days'],
    ['Office 5 days a week, 25 days paid leave, 3 months notice', null],
    ['A 5 day course', null],
    ['You will work an 8 hour shift', null],
    ['The project takes 40 hours', '40 hours'],
    ['As soon as possible', null],
  ])('time in %j', (t, x) => expect(durationIn(t)).toBe(x));
});
