import { redirect } from 'next/navigation';

export default async function AdoptionMessagesRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const adopterRaw = sp?.adopter ?? sp?.user_email;
  const adopter = typeof adopterRaw === 'string' ? adopterRaw : '';
  const query = new URLSearchParams({ type: 'adoption', id });
  if (adopter) query.set('adopter', adopter);
  redirect(`/messages?${query.toString()}`);
}
