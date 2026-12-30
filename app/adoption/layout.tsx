import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Adopt a Pet in Louisville, KY | Partner Shelters | Lumo Bites',
  description: 'Meet adoptable dogs and cats from Partner Shelters and rescues near Louisville, Kentucky, and send an adoption application.',
  alternates: { canonical: '/adoption' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
