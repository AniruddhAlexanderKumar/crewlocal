import { notFound, redirect } from 'next/navigation';
import { notificationDestination } from '../../../lib/coordination';
import { requireAccount } from '../../../lib/session';

export default async function OpenNotification({ params }: { params: Promise<{ id: string }> }) {
  const account = await requireAccount();
  const id = Number((await params).id);
  const destination = Number.isSafeInteger(id) && id > 0 && notificationDestination(account, id);
  if (!destination) notFound();
  redirect(destination);
}
