import { minutesBetween } from '@interrail/core';

const MAX_ATTEMPTS = 10;
const WINDOW_MINUTES = 15;

export class LoginLimiter {
  private readonly attempts = new Map<string, string[]>();

  private recent(key: string, now: string): string[] {
    const existing = this.attempts.get(key) ?? [];
    const recent = existing.filter((at) => {
      try {
        const elapsed = minutesBetween(at, now);
        return elapsed >= 0 && elapsed < WINDOW_MINUTES;
      } catch {
        return false;
      }
    });
    if (recent.length === 0) {
      this.attempts.delete(key);
    } else {
      this.attempts.set(key, recent);
    }
    return recent;
  }

  isLimited(email: string, ip: string, now: string): boolean {
    return (
      this.recent(`email:${email.toLowerCase()}`, now).length >= MAX_ATTEMPTS ||
      this.recent(`ip:${ip}`, now).length >= MAX_ATTEMPTS
    );
  }

  recordFailure(email: string, ip: string, now: string): void {
    const emailKey = `email:${email.toLowerCase()}`;
    const ipKey = `ip:${ip}`;
    const emailAttempts = this.recent(emailKey, now);
    emailAttempts.push(now);
    this.attempts.set(emailKey, emailAttempts);
    const ipAttempts = this.recent(ipKey, now);
    ipAttempts.push(now);
    this.attempts.set(ipKey, ipAttempts);
  }

  clearEmail(email: string): void {
    this.attempts.delete(`email:${email.toLowerCase()}`);
  }
}
