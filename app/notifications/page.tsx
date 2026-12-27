import { redirect } from 'next/navigation';

export default async function NotificationsRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const tab = typeof sp?.tab === 'string' ? sp.tab : 'alerts';
  redirect(`/messages?tab=${encodeURIComponent(tab)}`);
}
