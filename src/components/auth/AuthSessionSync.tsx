'use client';

import { useEffect } from 'react';
import { useAuth } from '@clerk/nextjs';
import {
  setClerkSessionSignedIn,
  useWorkspaceStore,
} from '@/stores/useWorkspaceStore';

/**
 * Keeps the client store aware of Clerk's signed-in state so signed-out
 * visitors never fire authenticated background fetches (/api/profile,
 * /api/workspaces, /api/keys, /api/usage) that would log 401 console errors,
 * while immediately hydrating server state as soon as a user signs in.
 */
export function AuthSessionSync() {
  const { isLoaded, isSignedIn } = useAuth();

  useEffect(() => {
    if (!isLoaded) return;
    const signedIn = Boolean(isSignedIn);
    setClerkSessionSignedIn(signedIn);
    if (signedIn) {
      void useWorkspaceStore.getState().hydrateFromServer();
    }
  }, [isLoaded, isSignedIn]);

  return null;
}
