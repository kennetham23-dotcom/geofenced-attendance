import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session as AuthSession } from '@supabase/supabase-js'
import { supabase, type Profile } from './lib/supabase'
import { noteFreshToken } from './lib/clock'

interface AuthState {
  session: AuthSession | null
  profile: Profile | null
  /** true once we've tried to load the profile for the current session */
  profileChecked: boolean
  loading: boolean
  /** profile couldn't be loaded (offline / server unreachable) */
  profileError: boolean
  refreshProfile: () => Promise<void>
}

const Ctx = createContext<AuthState>({ session: null, profile: null, profileChecked: false, loading: true, profileError: false, refreshProfile: async () => {} })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [profileChecked, setProfileChecked] = useState(false)
  const [profileError, setProfileError] = useState(false)

  async function loadProfile(uid: string | undefined, attempt = 0): Promise<void> {
    if (!uid) { setProfile(null); setProfileChecked(false); setProfileError(false); return }
    const { data, error } = await supabase.from('profiles').select('id,full_name,index_number,role,device_id').eq('id', uid).maybeSingle()
    if (error) {
      // network hiccup: retry instead of saying the account doesn't exist
      if (attempt < 5) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); return loadProfile(uid, attempt + 1) }
      setProfileError(true)
      return
    }
    setProfileError(false)
    setProfile(data as Profile | null)
    setProfileChecked(true)
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await loadProfile(data.session?.user.id)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      // a just-issued token tells us whether the phone's clock is right (see lib/clock.ts)
      if (e === 'SIGNED_IN' || e === 'TOKEN_REFRESHED') noteFreshToken(s?.access_token)
      setSession(s)
      // defer DB call out of the auth callback (supabase-js recommendation)
      setTimeout(() => loadProfile(s?.user.id), 0)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  return (
    <Ctx.Provider value={{ session, profile, profileChecked, loading, profileError, refreshProfile: () => loadProfile(session?.user.id) }}>
      {children}
    </Ctx.Provider>
  )
}

export const useAuth = () => useContext(Ctx)
