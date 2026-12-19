import { useId, useState, type SyntheticEvent } from 'react';
import { useApiKeys, useCreateApiKey, useDisableApiKey } from '../data/hooks';
import type { ApiKey, CreatedApiKey } from '../data/types';

function formatScopes(key: ApiKey): string {
  const scopes = key.permissions?.api;
  return scopes === undefined || scopes.length === 0 ? 'None' : scopes.join(', ');
}

export function SettingsPage() {
  const apiKeysQuery = useApiKeys();
  const createApiKey = useCreateApiKey();
  const disableApiKey = useDisableApiKey();
  const nameId = useId();
  const [name, setName] = useState('');
  const [readScope, setReadScope] = useState(true);
  const [writeScope, setWriteScope] = useState(false);
  const [newKey, setNewKey] = useState<CreatedApiKey | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const activeKeys = (apiKeysQuery.data ?? []).filter((key) => key.enabled);

  async function handleCreate(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setFormError('Name is required');
      return;
    }
    const scopes: ('read' | 'write')[] = [];
    if (readScope) {
      scopes.push('read');
    }
    if (writeScope) {
      scopes.push('write');
    }
    if (scopes.length === 0) {
      setFormError('Choose at least one scope');
      return;
    }
    try {
      const created = await createApiKey.mutateAsync({ name: trimmedName, scopes });
      setNewKey(created);
      setCopied(false);
      setName('');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not create API key');
    }
  }

  async function handleCopy() {
    if (newKey === null) {
      return;
    }
    try {
      await navigator.clipboard.writeText(newKey.token);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section>
      <h1>Settings</h1>
      <h2>API keys</h2>
      {apiKeysQuery.isPending && <p>Loading API keys...</p>}
      {apiKeysQuery.isError && (
        <p className="error" role="alert">
          {apiKeysQuery.error.message}
        </p>
      )}
      {apiKeysQuery.isSuccess && activeKeys.length === 0 && <p>No active API keys.</p>}
      {activeKeys.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Scopes</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {activeKeys.map((key) => (
              <tr key={key.id}>
                <td>{key.name}</td>
                <td>{formatScopes(key)}</td>
                <td>
                  <button
                    type="button"
                    onClick={() => {
                      disableApiKey.mutate(key.id);
                    }}
                    disabled={disableApiKey.isPending}
                  >
                    Disable
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form
        className="api-key-form"
        onSubmit={(event) => {
          void handleCreate(event);
        }}
      >
        <h3>Create API key</h3>
        <label htmlFor={nameId}>
          Key name
          <input
            id={nameId}
            name="key-name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            required
          />
        </label>
        <fieldset>
          <legend>Scopes</legend>
          <label>
            <input
              type="checkbox"
              checked={readScope}
              onChange={(event) => {
                setReadScope(event.target.checked);
              }}
            />
            Read
          </label>
          <label>
            <input
              type="checkbox"
              checked={writeScope}
              onChange={(event) => {
                setWriteScope(event.target.checked);
              }}
            />
            Write
          </label>
        </fieldset>
        <button type="submit" disabled={createApiKey.isPending}>
          Create API key
        </button>
        {formError !== null && (
          <p className="error" role="alert">
            {formError}
          </p>
        )}
      </form>
      {newKey !== null && (
        <section className="new-key" aria-label="New API key">
          <h3>New API key</h3>
          <p>Copy this key now. It will not be shown again.</p>
          <p>
            <code>{newKey.token}</code>
          </p>
          <button
            type="button"
            onClick={() => {
              void handleCopy();
            }}
          >
            Copy
          </button>
          {copied && <span role="status">Copied</span>}
        </section>
      )}
    </section>
  );
}
