import { seedRegions } from './support.ts';

export default async function globalSetup(): Promise<void> {
  await seedRegions();
}
