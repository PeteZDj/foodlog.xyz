// Foodlog client state — account-backed & offline-capable. The whole tracker
// state (goals, profile, date-keyed entries, weights, exercises, custom foods,
// meal photos) is cached to AsyncStorage AND synced to the server per account,
// so the phone and the website share one live log. Meal photos ride along as
// base64 on each item, exactly like the web client, so they show up on both.

import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import {
  DayEntry,
  DayTotals,
  DEFAULT_GOALS,
  ExerciseEntry,
  Food,
  FoodItem,
  FoodlogState,
  Goals,
  MealName,
  Profile,
  WeightEntry,
  totalsOf,
} from '@/data/types';
import { FOODS } from '@/data/foods';
import { api, ApiUser } from '@/data/api';
import { mergeFoodlogState } from '@/data/merge';
import { recordPositiveMilestoneAndMaybeReview } from '@/lib/googlePlay';
import { todayKey, uid } from '@/util';

import {loadJournal,saveJournal,removeJournal} from '@/data/journal-cache';
import {journalParts} from '@/data/journal-parts';
const AUTH_KEY = 'foodlog_auth_v1';

export interface User {
  id?: string;
  name: string;
  email: string;
  avatar?: string;
  scan_credits?: number;
}

interface Auth {
  token: string;
  user: User;
}

function emptyState(): FoodlogState {
  return {
    goals: { ...DEFAULT_GOALS },
    profile: {},
    entries: {},
    weights: [],
    exercises: [],
    customFoods: [],
    recentFoodIds: [],
    onboarded: false,
  };
}

/** Normalise a server state blob into a full FoodlogState (older web states may omit keys). */
function hydrate(raw: any): FoodlogState {
  const base = emptyState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    goals: { ...base.goals, ...(raw.goals || {}) },
    profile: { ...(raw.profile || {}) },
    entries: raw.entries && typeof raw.entries === 'object' ? raw.entries : {},
    weights: Array.isArray(raw.weights) ? raw.weights : [],
    exercises: Array.isArray(raw.exercises) ? raw.exercises : [],
    customFoods: Array.isArray(raw.customFoods) ? raw.customFoods : [],
    recentFoodIds: Array.isArray(raw.recentFoodIds) ? raw.recentFoodIds : [],
    // Existing web users have real data but never set this flag — treat them as onboarded.
    onboarded: raw.onboarded !== false,
  };
}

interface Ctx {
  ready: boolean;
  user: User | null;
  token: string | null;
  onboarded: boolean;
  syncing: boolean;
  syncStatus: string;

  register: (name: string, email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  signInWithSession: (token: string, user: User) => Promise<void>;
  logout: () => void;
  deleteAccount: () => Promise<void>;
  completeOnboarding: (profile: Partial<Profile>, goals: Partial<Goals>) => void;

  state: FoodlogState;
  goals: Goals;
  profile: Profile;

  getDay: (key: string) => DayEntry;
  totalsFor: (key: string) => DayTotals;
  loggedDayKeys: () => string[];
  foodyLog: { id: number; meal: MealName; first: boolean } | null;

  logFood: (key: string, food: Food, meal: MealName, servings: number) => void;
  addItem: (key: string, item: FoodItem) => void;
  updateItem: (key: string, id: string, patch: Partial<FoodItem>) => void;
  removeItem: (key: string, id: string) => void;
  setWater: (key: string, glasses: number) => void;

  setGoals: (patch: Partial<Goals>) => void;
  setProfile: (patch: Partial<Profile>) => void;

  addWeight: (w: WeightEntry) => void;
  addExercise: (e: Omit<ExerciseEntry, 'id'>) => void;

  customFoods: Food[];
  addCustomFood: (f: Omit<Food, 'id' | 'source'>) => Food;
  recentFoods: Food[];
}

const FoodlogContext = createContext<Ctx | null>(null);

export function FoodlogProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [auth, setAuth] = useState<Auth | null>(null);
  const [state, setState] = useState<FoodlogState>(() => emptyState());
  const [syncing, setSyncing] = useState(false);
  const [foodyLog, setFoodyLog] = useState<Ctx['foodyLog']>(null);
  const foodySequence = useRef(0);

  const stateRef = useRef(state);
  const authRef = useRef<Auth | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const uploading = useRef<string | null>(null);
  const changes = useRef(0);
  const dirty=useRef(false);
  const remoteRevision=useRef<{token:string; revision:string|null}|null>(null);
  const [syncStatus,setSyncStatus] = useState('Waiting for account');
  const owner = (session: Auth | null) => session?.user.id || session?.user.email || 'guest';
  const cache = (next: FoodlogState, session: Auth | null) =>
    saveJournal(owner(session), JSON.stringify(next)).catch(() => {
      if(authRef.current === session) setSyncStatus('Could not save this journal on the device');
    });
  const showState = (next: FoodlogState) => {stateRef.current=next;setState(next);};
  const cancelTimer = () => { if(timer.current) clearTimeout(timer.current); timer.current=null; };
  const push = useCallback(async function flush() {
    const session=authRef.current;
    if (!session || uploading.current===session.token) return;
    const snapshot=stateRef.current, revision=changes.current;
    uploading.current=session.token;
    setSyncing(true);
    try {
      for(const patch of journalParts(snapshot)) {
        if(authRef.current?.token!==session.token) return;
        await api.putState(session.token,patch);
      }
      if(authRef.current?.token===session.token){
        if(changes.current===revision){dirty.current=false;setSyncStatus('Synced to your account');}
        else {cancelTimer();timer.current=setTimeout(flush,200);}
      }
    } catch {
      if(authRef.current?.token===session.token){
        setSyncStatus('Upload pending · retrying');
        cancelTimer();timer.current=setTimeout(flush,30000);
      }
    } finally {
      if(uploading.current===session.token){uploading.current=null;setSyncing(false);}
    }
  },[]);
  const scheduleServerPush = useCallback(()=>{
    if(!authRef.current)return;
    changes.current++;dirty.current=true;
    setSyncStatus('Upload pending');
    cancelTimer();timer.current=setTimeout(push,800);
  },[push]);
  const refresh = useCallback(async (session: Auth, upload:boolean)=>{
    const start=changes.current;
    let retryUpload=upload;
    try{
      const {state:remote,revision}=await api.getState(session.token);
      if(authRef.current?.token!==session.token)return;
      remoteRevision.current={token:session.token,revision};
      if(remote){
        const latest=stateRef.current;
        const merged=hydrate(start===changes.current && !dirty.current ? mergeFoodlogState(latest,remote) : mergeFoodlogState(remote,latest));
        showState(merged);void cache(merged,session);
      }else if(Object.keys(stateRef.current.entries).length){retryUpload=true;}
    }catch{ /* Local meals can still be pushed if a read failed. */ }
    if(retryUpload && authRef.current?.token===session.token)scheduleServerPush();
  },[scheduleServerPush]);
  const clearAuth = useCallback(async () => {
    setFoodyLog(null);
    cancelTimer();dirty.current=false;changes.current++;authRef.current=null;setAuth(null);setSyncing(false);setSyncStatus('Waiting for account');
    showState(emptyState());await AsyncStorage.removeItem(AUTH_KEY);
  },[]);
  useEffect(()=>{
    let live=true;
    (async()=>{
      try{
        const raw=await AsyncStorage.getItem(AUTH_KEY);
        const session:Auth|null=raw?JSON.parse(raw):null;
        const legacyOwner=await AsyncStorage.getItem('foodlog_legacy_owner');
        if(session && !legacyOwner)await AsyncStorage.setItem('foodlog_legacy_owner',owner(session));
        const stored=await loadJournal(owner(session),!!session && (!legacyOwner || legacyOwner===owner(session))).catch(()=>null);
        if(!live)return;
        if(stored)showState(hydrate(JSON.parse(stored)));
        authRef.current=session;setAuth(session);setReady(true);
        if(session){
          await refresh(session,!!stored);
          if(authRef.current?.token!==session.token)return;
          const me=await api.me(session.token);
          if(authRef.current?.token!==session.token)return;
          if(!me.user){await clearAuth();return;}
          const updated={...session,user:{...session.user,...me.user}};
          authRef.current=updated;setAuth(updated);await AsyncStorage.setItem(AUTH_KEY,JSON.stringify(updated));
          if(!stored && !changes.current)setSyncStatus('Account connected');
        }
      }catch{}finally{if(live)setReady(true);}
    })();
    const sub=AppState.addEventListener('change',(next:AppStateStatus)=>{
      const session=authRef.current;if(!session)return;
      if(next==='active')void refresh(session,dirty.current);
      else if(dirty.current)void push();
    });
    let checking=false;
    const poll=setInterval(async()=>{
      const session=authRef.current;
      if(!session || AppState.currentState!=='active' || dirty.current || uploading.current || checking)return;
      checking=true;
      try {
        const {revision}=await api.revision(session.token);
        if(authRef.current?.token===session.token && !dirty.current &&
          (remoteRevision.current?.token!==session.token || revision!==remoteRevision.current.revision))await refresh(session,false);
      } catch { /* Keep the local diary available until the server is reachable. */ }
      finally { checking=false; }
    },15000);
    return ()=>{live=false;clearInterval(poll);sub.remove();cancelTimer();};
  },[clearAuth,push,refresh]);
  const persist=useCallback((next:FoodlogState)=>{
    showState(next);void cache(next,authRef.current);scheduleServerPush();
  },[scheduleServerPush]);
  const applyAuth=useCallback(async(result:{token:string;user:ApiUser})=>{
    const session:Auth={token:result.token,user:result.user};
    const same=!!authRef.current && owner(authRef.current)===owner(session);
    const previous=same?stateRef.current:null;
    if (!same) setFoodyLog(null);
    authRef.current=session;setAuth(session);cancelTimer();dirty.current=false;changes.current++;

    await AsyncStorage.setItem(AUTH_KEY,JSON.stringify(session));
    const stored=previous ? null : await loadJournal(owner(session),false);
    if(authRef.current?.token!==session.token)return;
    const next=previous || (stored?hydrate(JSON.parse(stored)):emptyState());
    if(!next.profile.displayName)next.profile.displayName=result.user.name;
    if(!next.profile.email)next.profile.email=result.user.email;
    if(!next.profile.photo && result.user.avatar)next.profile.photo=result.user.avatar;
    showState(next);void cache(next,session);setReady(true);
    await refresh(session,!!previous || !!stored);
  },[refresh]);
  const register = useCallback(async (name: string, email: string, password: string) => {
    const res = await api.register(name, email, password);
    await applyAuth(res);
  }, [applyAuth]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    await applyAuth(res);
  }, [applyAuth]);

  const signInWithSession = useCallback(async (token: string, user: User) => {
    await applyAuth({ token, user: { id: user.id || '', name: user.name, email: user.email, avatar: user.avatar, scan_credits: user.scan_credits } });
  }, [applyAuth]);

  const logout = useCallback(() => {
    const tok = authRef.current?.token;
    if (tok) api.logout(tok).catch(() => {});
    cancelTimer();
    clearAuth();
  }, [clearAuth]);

  const deleteAccount = useCallback(async () => {
    const tok = authRef.current?.token;
    cancelTimer();
    if (tok) {
      await api.deleteAccount(tok, 'DELETE');
    }
    await removeJournal(owner(authRef.current));
    await clearAuth();
  }, [clearAuth]);

  const completeOnboarding = useCallback((profilePatch: Partial<Profile>, goalsPatch: Partial<Goals>) => {
    const next: FoodlogState = {
      ...stateRef.current,
      profile: { ...stateRef.current.profile, ...profilePatch },
      goals: { ...stateRef.current.goals, ...goalsPatch },
      onboarded: true,
    };
    persist(next);
  }, [persist]);

  // ── diary operations ──
  const getDay = useCallback(
    (key: string): DayEntry => state.entries[key] ?? { water: 0, items: [] },
    [state.entries],
  );
  const totalsFor = useCallback((key: string) => totalsOf(getDay(key).items), [getDay]);
  const loggedDayKeys = useCallback(
    () =>
      Object.keys(state.entries)
        .filter((k) => state.entries[k]?.items?.some(item => !item.planned) && k <= todayKey())
        .sort((a, b) => (a < b ? 1 : -1)),
    [state.entries],
  );

  const mutateDay = useCallback(
    (key: string, fn: (day: DayEntry) => DayEntry) => {
      const day = stateRef.current.entries[key] ?? { water: 0, items: [] };
      persist({
        ...stateRef.current,
        entries: { ...stateRef.current.entries, [key]: fn({ water: day.water, items: [...day.items] }) },
      });
    },
    [persist],
  );

  const addItem = useCallback(
    (key: string, item: FoodItem) => {
      const first = !stateRef.current.entries[key]?.items?.some(entry => !entry.planned);
      mutateDay(key, (d) => ({ ...d, items: [...d.items, item] }));
      if (key === todayKey() && !item.planned) {
        setFoodyLog({ id: ++foodySequence.current, meal: item.meal, first });
      }
      recordPositiveMilestoneAndMaybeReview('AI Photo Scan Logged').catch(() => {});
    },
    [mutateDay],
  );

  const logFood = useCallback(
    (key: string, food: Food, meal: MealName, servings: number) => {
      const id = uid();
      const item: FoodItem = {
        id,
        entryId: id,
        name: food.name,
        serving: food.serving,
        meal,
        category: food.category,
        servings,
        calories: food.calories,
        protein: food.protein,
        carbs: food.carbs,
        fat: food.fat,
        fiber: food.fiber,
        sugar: food.sugar,
        sodium: food.sodium,
        satFat: food.satFat,
        calcium: food.calcium,
        iron: food.iron,
        potassium: food.potassium,
        loggedAt: new Date().toISOString(),
      };
      const recents = [food.id, ...stateRef.current.recentFoodIds.filter((i) => i !== food.id)].slice(0, 20);
      const day = stateRef.current.entries[key] ?? { water: 0, items: [] };
      persist({
        ...stateRef.current,
        recentFoodIds: recents,
        entries: { ...stateRef.current.entries, [key]: { water: day.water, items: [...day.items, item] } },
      });
      if (key === todayKey()) {
        setFoodyLog({ id: ++foodySequence.current, meal, first: !day.items.some(entry => !entry.planned) });
      }
      recordPositiveMilestoneAndMaybeReview('Meal Logged').catch(() => {});
    },
    [persist],
  );

  const updateItem = useCallback(
    (key: string, id: string, patch: Partial<FoodItem>) =>
      mutateDay(key, (d) => ({ ...d, items: d.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) })),
    [mutateDay],
  );
  const removeItem = useCallback(
    (key: string, id: string) => mutateDay(key, (d) => ({ ...d, items: d.items.filter((it) => it.id !== id) })),
    [mutateDay],
  );
  const setWater = useCallback(
    (key: string, glasses: number) => mutateDay(key, (d) => ({ ...d, water: Math.max(0, glasses) })),
    [mutateDay],
  );

  const setGoals = useCallback(
    (patch: Partial<Goals>) => persist({ ...stateRef.current, goals: { ...stateRef.current.goals, ...patch } }),
    [persist],
  );
  const setProfile = useCallback(
    (patch: Partial<Profile>) => persist({ ...stateRef.current, profile: { ...stateRef.current.profile, ...patch } }),
    [persist],
  );

  const addWeight = useCallback(
    (w: WeightEntry) => {
      const weights = [...stateRef.current.weights.filter((x) => x.date !== w.date), w].sort((a, b) =>
        a.date < b.date ? -1 : 1,
      );
      persist({ ...stateRef.current, weights, profile: { ...stateRef.current.profile, currentWeight: w.weight } });
    },
    [persist],
  );
  const addExercise = useCallback(
    (e: Omit<ExerciseEntry, 'id'>) => persist({ ...stateRef.current, exercises: [{ ...e, id: uid() }, ...stateRef.current.exercises] }),
    [persist],
  );
  const addCustomFood = useCallback(
    (f: Omit<Food, 'id' | 'source'>): Food => {
      const food: Food = { ...f, id: `c_${uid()}`, source: 'custom' };
      persist({ ...stateRef.current, customFoods: [food, ...stateRef.current.customFoods] });
      return food;
    },
    [persist],
  );

  const recentFoods = useMemo(() => {
    const all = [...state.customFoods, ...FOODS];
    const map = new Map(all.map((f) => [f.id, f]));
    return state.recentFoodIds.map((id) => map.get(id)).filter(Boolean) as Food[];
  }, [state.recentFoodIds, state.customFoods]);

  const value = useMemo<Ctx>(
    () => ({
      ready,
      user: auth?.user || null,
      token: auth?.token || null,
      onboarded: !!state.onboarded,
      syncing,
      syncStatus,
      register,
      login,
      signInWithSession,
      logout,
      deleteAccount,
      completeOnboarding,
      state,
      goals: state.goals,
      profile: state.profile,
      getDay,
      totalsFor,
      loggedDayKeys,
      foodyLog,
      logFood,
      addItem,
      updateItem,
      removeItem,
      setWater,
      setGoals,
      setProfile,
      addWeight,
      addExercise,
      customFoods: state.customFoods,
      addCustomFood,
      recentFoods,
    }),
    [ready, auth, state, syncing, syncStatus, register, login, signInWithSession, logout, deleteAccount, completeOnboarding, getDay, totalsFor, loggedDayKeys, foodyLog, logFood, addItem, updateItem, removeItem, setWater, setGoals, setProfile, addWeight, addExercise, addCustomFood, recentFoods],
  );

  return <FoodlogContext.Provider value={value}>{children}</FoodlogContext.Provider>;
}

export function useFoodlog(): Ctx {
  const ctx = useContext(FoodlogContext);
  if (!ctx) throw new Error('useFoodlog must be used within FoodlogProvider');
  return ctx;
}
