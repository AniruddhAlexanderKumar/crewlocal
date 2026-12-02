export const jobCategories = [
  'Delivery and moving',
  'Events',
  'Cleaning',
  'Warehouse',
  'Retail and hospitality',
  'Maintenance',
  'Other',
] as const;

export type JobCategory = typeof jobCategories[number];

export function isJobCategory(value: string): value is JobCategory {
  return jobCategories.some(category => category === value);
}
