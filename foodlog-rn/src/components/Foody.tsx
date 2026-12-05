import * as Notifications from 'expo-notifications';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, View } from 'react-native';
import Svg, { Ellipse, Path } from 'react-native-svg';
import { MealName } from '@/data/types';
import { useFoodlog } from '@/store';
import { MEALS, font } from '@/theme';
import { Txt } from '@/ui';
import { addDays, dateKey, parseKey } from '@/util';

export const mealColors: Record<MealName, { ink: string; fill: string; wash: string }> = {
  Breakfast: { ink: '#205B36', fill: '#BFE1A7', wash: '#ECF8E5' },
  Lunch: { ink: '#155E46', fill: '#A7DFC1', wash: '#E4F8EC' },
  Dinner: { ink: '#4A397D', fill: '#D8CCF6', wash: '#F1ECFC' },
  Snacks: { ink: '#7A481F', fill: '#F4D5A3', wash: '#FFF2DB' },
};

const mealArt: Record<MealName, string> = {
  Breakfast: 'M4 17h16M7 17a5 5 0 0 1 10 0M12 3v2M4 8l2 2m14-2-2 2M3 21h18',
  Lunch: 'M5 11.5h14a1 1 0 0 1 1 1 8 8 0 0 1-16 0 1 1 0 0 1 1-1ZM9 21h6M8 8q-2-2 0-4m4 4q-2-2 0-5m4 5q-2-2 0-4',
  Dinner: 'M6 18a7.5 7.5 0 1 0 9.6-10A6 6 0 0 1 6 18Zm3-13v4m-2-2h4m7-4v4m-2-2h4',
  Snacks: 'M12 8c-4-4-10-.4-8 6 1.4 4.5 4 7.5 8 5.5 4 2 6.6-1 8-5.5 2-6.4-4-10-8-6Zm0 0q0-5 5-5',
};

export function MealMark({ meal, filled, size = 20 }: { meal: MealName; filled: boolean; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path d={mealArt[meal]} stroke={filled ? mealColors[meal].ink : '#647269'} strokeWidth={1.55} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

function Mascot() {
  return (
    <Svg width={66} height={66} viewBox="0 0 96 96" fill="none" accessible={false}>
      <Ellipse cx="48" cy="85" rx="25" ry="5" fill="#164E36" opacity={0.15} />
      <Path d="M50 25c1-12 7-18 21-18-1 11-8 17-21 18Z" fill="#8BDC67" stroke="#225844" strokeWidth={3} />
      <Path d="M23 59c-9 2-13-3-13-9m63 9c8-1 13-7 13-14M36 76l-4 7m25-7 5 7" stroke="#225844" strokeWidth={4.5} strokeLinecap="round" />
      <Path d="M50 23C31 22 18 34 19 52c0 20 12 28 28 28 17 0 29-10 29-25 0-11-7-18-17-18-10 0-15 5-15 12" stroke="#225844" strokeWidth={14} strokeLinecap="round" />
      <Path d="M50 23C31 22 18 34 19 52c0 20 12 28 28 28 17 0 29-10 29-25 0-11-7-18-17-18-10 0-15 5-15 12" stroke="#66C957" strokeWidth={9} strokeLinecap="round" />
      <Path d="M37 58v3m21-3v3M43 66q5 6 10 0" stroke="#163D30" strokeWidth={3.4} strokeLinecap="round" />
      <Path d="M30 65h2m31 0h2" stroke="#F7C28D" strokeWidth={3} strokeLinecap="round" />
    </Svg>
  );
}

const reminderPrefix = 'foodlog.foody.';
const reminderHours = [12, 19];
let greeted = '';
if (Platform.OS === 'android' || Platform.OS === 'ios') {
  Notifications.setNotificationHandler({
    handleNotification: async notice => ({
      shouldShowBanner: notice.request.content.data?.foody === true,
      shouldShowList: notice.request.content.data?.foody === true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

function reminders() {
  return Notifications.getAllScheduledNotificationsAsync()
    .then(scheduled => scheduled.filter(item => item.identifier.startsWith(reminderPrefix)));
}

async function setReminders(on: boolean) {
  if (on) {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('foody', {
        name: 'Foody meal reminders', importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    const permission = await Notifications.requestPermissionsAsync();
    if (!permission.granted) return false;
  }
  for (const entry of await reminders()) await Notifications.cancelScheduledNotificationAsync(entry.identifier);
  if (!on) return true;
  try {
    for (const hour of reminderHours) {
      await Notifications.scheduleNotificationAsync({
        identifier: reminderPrefix + hour,
        content: { title: 'Foody says: FEED ME NOW!', body: 'I eat food data. Got a meal to log? Feed me in Foodlog.', data: { foody: true } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute: 30, channelId: 'foody' },
      });
    }
    return true;
  } catch (error) {
    for (const entry of await reminders()) await Notifications.cancelScheduledNotificationAsync(entry.identifier);
    throw error;
  }
}

export function Foody({ date, meals, onLog }: { date: string; meals: Set<MealName>; onLog: () => void }) {
  const { user, loggedDayKeys, foodyLog } = useFoodlog();
  const logged = new Set(loggedDayKeys());
  const keyAt = (offset: number) => dateKey(addDays(parseKey(date), offset));
  let streak = 0;
  for (let offset = logged.has(date) ? 0 : -1; logged.has(keyAt(offset)); offset--) streak++;
  const full = meals.size === MEALS.length;
  const [status, setStatus] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const canSchedule = Platform.OS === 'ios' || Platform.OS === 'android';
  const movement = useRef(new Animated.Value(0)).current;
  const lastLog = useRef(0);
  const identity = user?.email;

  useEffect(() => {
    if (!canSchedule) return;
    let active = true;
    reminders().then(items => { if (active) setEnabled(items.length > 0); }).catch(() => {});
    return () => { active = false; };
  }, [canSchedule]);

  useEffect(() => {
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
      if (reduced) movement.setValue(0);
    });
    return () => { sub.remove(); movement.stopAnimation(); };
  }, [movement]);

  useEffect(() => {
    const freshLog = Boolean(foodyLog && foodyLog.id !== lastLog.current);
    const greetingKey = identity ? identity + '/' + date : '';
    const greeting = greetingKey && greetingKey !== greeted;
    if (greeting) greeted = greetingKey;
    if (!freshLog && !greeting) return;
    if (freshLog && foodyLog) {
      lastLog.current = foodyLog.id;
      setStatus(full ? 'Foody is full of food data!' : foodyLog.first ? 'Your streak is safe for today!' : 'Om nom nom. Thanks for the food data!');
    }
    // The permission query may still be running on the first paint.
    let running = true;
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (reduced || !running) return;
      movement.setValue(0);
      const bounce = (duration: number) => Animated.sequence([
        Animated.timing(movement, { toValue: 1, duration, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(movement, { toValue: 0, speed: 24, bounciness: 9, useNativeDriver: true }),
      ]);
      if (freshLog && full) Animated.sequence([bounce(190), bounce(190)]).start();
      else bounce(freshLog ? 170 : 280).start();
    }).catch(() => {});
    return () => { running = false; };
  }, [date, foodyLog, full, identity, movement]);

  async function toggleReminder() {
    setBusy(true);
    try {
      const changed = await setReminders(!enabled);
      if (changed) {
        setEnabled(!enabled);
        setStatus(enabled ? 'Foody reminders are muted.' : 'Foody will check in at 12:30 and 19:30.');
      } else setStatus('Allow Foodlog notifications in your phone settings to hear from Foody.');
    } catch {
      setStatus('Could not change reminders. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ padding: 14, gap: 12, borderRadius: 18, borderWidth: 1, borderColor: '#BAD5AF',
      backgroundColor: full ? '#E6F3C1' : meals.size ? '#EEF8E5' : '#F5F7F3' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Animated.View style={{ borderRadius: 36, backgroundColor: '#D8EDC8', transform: [
          { translateY: movement.interpolate({ inputRange: [0, 1], outputRange: [0, -7] }) },
          { scale: movement.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) },
        ] }}>
          <Mascot />
        </Animated.View>
        <View style={{ flex: 1, gap: 4 }}>
          <Txt f={font.black} size={19} color="#194E32">{streak ? `${streak}-day streak` : 'Check in with Foody'}</Txt>
          <Txt size={13} color="#355B42" accessibilityLiveRegion="polite">
            {status || (full ? 'I’m full of food data!' : meals.size ? 'Good data! Bring me another log whenever you’re ready.' : 'Feeeeed me! Log a meal to feed Foody.')}
          </Txt>
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }}>
        {Array.from({ length: 7 }, (_, index) => {
          const key = keyAt(index - 6);
          const done = logged.has(key);
          const info = parseKey(key);
          return (
            <View key={key} accessible accessibilityLabel={`${key}, ${done ? 'meal logged' : 'no meal logged'}`} style={{ alignItems: 'center', gap: 3 }}>
              <Txt size={10} color="#355B42">{info.toLocaleDateString(undefined, { weekday: 'narrow' })}</Txt>
              <View style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 12,
                borderWidth: key === date ? 2 : 1, borderColor: '#6D9C70', backgroundColor: done ? '#276640' : '#FFFFFF' }}>
                <Txt size={11} color={done ? '#FFFFFF' : '#355B42'}>{done ? '✓' : info.getDate()}</Txt>
              </View>
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {MEALS.map(meal => <View key={meal} accessible accessibilityLabel={`${meal}, ${meals.has(meal) ? 'logged' : 'empty'}`}
          style={{ padding: 5, borderRadius: 8, backgroundColor: meals.has(meal) ? mealColors[meal].fill : '#FFFFFF' }}>
          <MealMark meal={meal} filled={meals.has(meal)} size={18} />
        </View>)}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <Pressable accessibilityRole="button" onPress={onLog} style={{ paddingHorizontal: 13, paddingVertical: 9, borderRadius: 10, backgroundColor: '#246E46' }}>
          <Txt f={font.bold} size={13} color="#FFFFFF">{meals.size ? 'Log another meal' : 'Log a meal'}</Txt>
        </Pressable>
        {canSchedule && <Pressable accessibilityRole="switch" accessibilityState={{ checked: enabled, disabled: busy }} onPress={toggleReminder} disabled={busy}>
          <Txt size={12} color="#205B36">{enabled ? 'Mute Foody' : 'Enable reminders'}</Txt>
        </Pressable>}
      </View>
    </View>
  );
}
