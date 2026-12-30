import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Lost & Found Pets Map in Louisville, KY | Lumo Bites',
  description: 'Post a lost or found pet, see reports near you on a map, and search by photo for possible matches. Free for pet owners in Louisville and beyond.',
  alternates: { canonical: '/lost-pets' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
