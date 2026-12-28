// Smooth page changes: each route fades in. Opacity only on purpose, because a transform
// here would break position:fixed elements (top bar, bottom bar, full-screen map).
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="lp-page-enter">{children}</div>;
}
