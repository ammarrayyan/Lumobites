import { redirect } from 'next/navigation';

export default async function SitterDetailRedirectPage({
  params,
}: {
  params: Promise<{ sitterId: string }>;
}) {
  const { sitterId } = await params;
  redirect(`/petsitting?sitter=${encodeURIComponent(sitterId)}`);
}
