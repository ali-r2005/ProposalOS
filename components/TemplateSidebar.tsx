'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useLocale } from '@/components/LocaleProvider';
import type { TemplateSummary } from '@/lib/engine/types';
import { http } from '@/lib/utils/http';

export default function TemplateSidebar({ templateId }: { templateId: string }) {
  const pathname = usePathname();
  const { t } = useLocale();
  const [canTry, setCanTry] = useState(false);

  // Only a template filled from a source (the CRM) can be tried on a record.
  useEffect(() => {
    http
      .get<TemplateSummary[]>('/api/templates')
      .then(({ data }) => setCanTry(data.some((template) => template.id === templateId && template.source)))
      .catch(() => setCanTry(false));
  }, [templateId]);
  const tabs = [
    { href: `/templates/${templateId}/new`, label: t('sidebar.new') },
    ...(canTry ? [{ href: `/templates/${templateId}/try`, label: t('try.title') }] : []),
    { href: `/templates/${templateId}/history`, label: t('sidebar.history') },
    { href: `/templates/${templateId}/admin`, label: t('sidebar.admin') },
  ];

  return (
    <aside className="w-48 shrink-0">
      <Link
        href="/"
        className="mb-8 block text-sm text-[var(--app-muted)] transition hover:text-[var(--app-accent)]"
      >
        {t('sidebar.back')}
      </Link>
      <nav className="flex flex-col gap-1">
        {tabs.map((tab) => {
          const active = pathname === tab.href || pathname?.startsWith(`${tab.href}/`);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                active
                  ? 'bg-[var(--app-accent)] text-white'
                  : 'text-[var(--app-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
