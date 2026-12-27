import { redirect } from 'next/navigation';

export default async function PetSittingMessagesRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/messages?type=sitter&id=${encodeURIComponent(id)}`);
}
