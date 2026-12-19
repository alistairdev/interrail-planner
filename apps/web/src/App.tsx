import { useEffect, useState } from 'react';

export interface Health {
  status: string;
  db: string;
}

export function healthLabel(health: Health | null): string {
  if (health === null) {
    return 'Checking health...';
  }
  return `Service: ${health.status}, database: ${health.db}`;
}

export function HealthStatus({ health }: { health: Health | null }) {
  return <p>{healthLabel(health)}</p>;
}

function isHealth(value: unknown): value is Health {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    typeof value.status === 'string' &&
    'db' in value &&
    typeof value.db === 'string'
  );
}

export async function fetchHealth(): Promise<Health> {
  try {
    const response = await fetch('/api/v1/health');
    const body: unknown = await response.json();
    if (isHealth(body)) {
      return body;
    }
    return { status: 'error', db: 'unknown' };
  } catch {
    return { status: 'error', db: 'unknown' };
  }
}

export function loadHealth(setHealth: (health: Health) => void): void {
  void fetchHealth().then(setHealth);
}

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    loadHealth(setHealth);
  }, []);

  return (
    <main>
      <h1>Interrail Planner</h1>
      <HealthStatus health={health} />
    </main>
  );
}
