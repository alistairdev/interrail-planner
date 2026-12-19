import { createAuthClient } from 'better-auth/react';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthSession {
  user: AuthUser;
}

export interface AuthClient {
  getSession(): Promise<AuthSession | null>;
  signIn(email: string, password: string): Promise<AuthSession>;
  signOut(): Promise<void>;
}

const betterAuthClient = createAuthClient({ basePath: '/api/v1/auth' });

function sessionFromUser(user: AuthUser): AuthSession {
  return { user: { id: user.id, email: user.email, name: user.name } };
}

export const authClient: AuthClient = {
  async getSession() {
    const result = await betterAuthClient.getSession();
    if (result.data === null) {
      return null;
    }
    return sessionFromUser(result.data.user);
  },

  async signIn(email, password) {
    const result = await betterAuthClient.signIn.email({ email, password });
    if (result.error !== null) {
      throw new Error(result.error.message ?? 'Sign in failed');
    }
    return sessionFromUser(result.data.user);
  },

  async signOut() {
    await betterAuthClient.signOut();
  },
};
