import { useState } from 'react';
import { useAuth } from './context';

export function SignOutButton() {
  const { signOut } = useAuth();
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setError(null);
    try {
      await signOut();
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : 'Sign out failed');
    }
  }

  return (
    <>
      <button
        type="button"
        className="button-quiet"
        onClick={() => {
          void handleClick();
        }}
      >
        Sign out
      </button>
      {error !== null && (
        <span className="error" role="alert">
          {error}
        </span>
      )}
    </>
  );
}
