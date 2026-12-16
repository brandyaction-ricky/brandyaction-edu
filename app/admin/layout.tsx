import type { Metadata } from 'next';
import { AdminWorkspace } from '@/app/ui/admin-workspace';

import '@/app/ui/final/product-editor.css';
import '@/app/ui/final/learning-editor.css';
// Keep the shared Admin contract last so legacy page CSS cannot override it.
import '@/features/admin-ui/styles/admin-system.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '운영 관리 | BrandyAction EDU', robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminWorkspace>{children}</AdminWorkspace>;
}
