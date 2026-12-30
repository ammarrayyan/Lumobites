import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Pet Sitters in Louisville, KY | Lumo Bites',
  description: 'Find local pet sitters with ID-checked profiles, message them and book care for your dog or cat.',
  alternates: { canonical: '/petsitting' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
