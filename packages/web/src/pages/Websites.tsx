import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type WebsiteView } from '../api';
import { useUrlState } from '../lib/urlState';
import { EmptyState, ErrorBanner, PageHeader, Spinner } from '../components/ui';

export function WebsitesPage() {
  const queryClient = useQueryClient();
  // Addressable so "add your site here" can be a link straight to the form.
  const [addParam, setAddParam] = useUrlState('add');
  const showForm = addParam === 'open';
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['websites'],
    queryFn: () => api.get<WebsiteView[]>('/api/websites'),
  });

  const create = useMutation({
    mutationFn: () => api.post<WebsiteView>('/api/websites', { name, baseUrl }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['websites'] });
      setAddParam(null);
      setName('');
      setBaseUrl('');
    },
  });

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    create.mutate();
  };

  if (isLoading) return <Spinner />;
  if (error) return <ErrorBanner error={error} />;

  return (
    <div>
      <PageHeader
        title="Websites"
        subtitle="Each website has its own flows, baselines and recording whitelist."
        actions={
          <button
            type="button"
            className="btn-primary"
            onClick={() => setAddParam(showForm ? null : 'open')}
          >
            {showForm ? 'Cancel' : 'Add website'}
          </button>
        }
      />

      {showForm && (
        <form onSubmit={submit} className="card mb-6 space-y-4 p-5">
          {create.error && <ErrorBanner error={create.error} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="name" className="label">
                Name
              </label>
              <input
                id="name"
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Marketing site"
                required
              />
            </div>
            <div>
              <label htmlFor="baseUrl" className="label">
                Base URL — where runs replay against by default
              </label>
              <input
                id="baseUrl"
                className="input"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder="https://staging.example.com"
                required
              />
            </div>
          </div>
          <button type="submit" className="btn-primary" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create website'}
          </button>
        </form>
      )}

      {data && data.length === 0 ? (
        <EmptyState
          title="No websites yet"
          hint="Add one, whitelist the origin you develop on, then drop the recorder snippet into that site."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data?.map((website) => (
            <Link
              key={website.id}
              to={`/websites/${website.id}`}
              className="card block p-5 transition-shadow hover:shadow-md"
            >
              <h2 className="font-semibold text-slate-900">{website.name}</h2>
              <p className="mt-1 truncate text-sm text-slate-500">{website.baseUrl}</p>
              <p className="mt-3 font-mono text-xs text-slate-400">{website.projectKey}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
