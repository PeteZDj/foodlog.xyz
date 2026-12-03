import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as Picker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, NativeModules, Platform, Modal, Pressable, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFoodlog } from '@/store';
import { C, font } from '@/theme';
import { todayKey, uid } from '@/util';
import { Txt } from '@/ui';

const meta = require('@/lib/photoMetadata.cjs');
type Info = {takenLocal:string|null;utcOffset:string|null;mealTag:string|null;latitude:number|null;longitude:number|null};
type Row = { key:string; asset:Picker.ImagePickerAsset; info:Info; status:string; saved:boolean };
const action = {paddingVertical:12,paddingHorizontal:16,backgroundColor:C.brandDark,borderRadius:14,alignItems:'center' as const};
export default function PhotoImport() {
  const { token } = useFoodlog();
  const {date} = useLocalSearchParams<{date:string}>();
  const day = date || todayKey();
  const [rows,setRows] = useState<Row[]>([]);
  const [editMeal,setEditMeal]=useState<string|null>(null);
  const [gps,setGps] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const lock = useRef(false);

  async function select() {
    if(lock.current) return;
    lock.current=true; setBusy(true); setError('');
    try {
      const result=await Picker.launchImageLibraryAsync({mediaTypes:['images'],allowsMultipleSelection:true,selectionLimit:30,quality:1,
        legacy:Platform.OS==='android' && Number(Platform.Version)<=32});
      if(result.canceled) return;
      const batch:Row[]=[];
      for(const asset of result.assets) {
        const exif=await NativeModules.MealPictures.metadata(asset.uri).catch(()=>({}));
        batch.push({key:uid(),asset,info:meta.metadata(exif),status:'',saved:false});
      }
      setRows(old=>[...old,...batch]);
    } catch(e:any){setError(e.message || 'Could not open these photos.');}
    finally {lock.current=false;setBusy(false);}
  }
  async function save() {
    if(lock.current) return;
    if(!token){setError('Sign in to save photos to your diary.');return;}
    lock.current=true;setBusy(true);setError('');
    const update=(key:string,status:string,saved=false)=>setRows(old=>old.map(r=>r.key===key?{...r,status,saved}:r));
    try {
      const auto=Platform.OS==='android' && Number(Platform.Version)>=29 && await AsyncStorage.getItem('foodlog.gallery.auto')!=='off';
      for (const row of rows.filter(r=>!r.saved)) {
        update(row.key,'Saving…');
        try {
          const {width,height,uri}=row.asset;
          const resize=width>=height?{width:Math.min(width||1024,1024)}:{height:Math.min(height||1024,1024)};
          const out=await manipulateAsync(uri,[{resize}],{format:SaveFormat.JPEG,compress:0.62,base64:true});
          if(!out.base64) throw new Error('Cannot read this image.');
          const image='data:image/jpeg;base64,'+out.base64;
          const res=await fetch('https://foodlog.xyz/api/meal-photos',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
            body:JSON.stringify({...row.info,day:row.info.takenLocal?.slice(0,10)||day,latitude:gps?row.info.latitude:null,longitude:gps?row.info.longitude:null,importKey:row.key,image})});
          if(!res.ok) throw new Error((await res.json()).error||'Upload failed.');
          let message='Saved · Ready to scan';
          if(auto) try {await NativeModules.MealPictures.save(image);} catch {message='Uploaded · Gallery copy unavailable';}
          update(row.key,message,true);
        } catch(e:any){update(row.key,e.message || 'Upload failed. Retry to continue.');}
      }
    } catch(e:any){setError(e.message);} finally{lock.current=false;setBusy(false);}
  }
  const pending=rows.filter(r=>!r.saved).length;
  return <SafeAreaView style={{flex:1,backgroundColor:C.bg}}>
    <LinearGradient colors={['#073F35','#087554']} start={{x:0,y:0}} end={{x:1,y:1}} style={{padding:18,gap:8}}>
      <Pressable accessibilityRole="button" onPress={()=>router.back()}><Txt color="#C9F8E2">‹  Back to diary</Txt></Pressable>
      <Txt size={27} color="white" f={font.bold}>Import meal photos</Txt>
      <Txt color="#D9F6E9">Camera dates sort your photos into meals. Save now and scan them when you’re ready.</Txt>
    </LinearGradient>
    <FlatList data={rows} keyExtractor={r=>r.key} contentContainerStyle={{padding:14,gap:8}} ListHeaderComponent={<View style={{gap:10}}>
      <Pressable disabled={busy} style={action} onPress={select}><Txt color="white" f={font.bold}>Choose photos</Txt></Pressable>
      <View style={{backgroundColor:C.card,borderRadius:16,padding:12,flexDirection:'row',alignItems:'center',gap:12}}>
        <View style={{flex:1}}><Txt f={font.bold}>Include camera location</Txt><Txt size={12} color={C.muted}>Only when the original photo contains coordinates.</Txt></View>
        <Switch accessibilityLabel="Include camera location" disabled={busy} value={gps} onValueChange={setGps}/>
      </View>
      <Txt size={12} color={C.muted}>Photos without a camera time use diary date {day}.</Txt>
      {!!error && <Txt color={C.danger}>{error}</Txt>}
    </View>} renderItem={({item:r})=><View style={{flexDirection:'row',alignItems:'center',gap:12,padding:10,backgroundColor:C.card,borderColor:C.line,borderWidth:1,borderRadius:15}}>
      <Image source={{uri:r.asset.uri}} style={{width:58,height:58,borderRadius:10}}/>
      <View style={{flex:1,gap:2}}><Pressable disabled={busy||r.saved} accessibilityLabel="Change meal tag" onPress={()=>setEditMeal(r.key)}><Txt f={font.bold}>{r.info.mealTag || 'Choose meal'} {r.saved?'':'⌄'}</Txt></Pressable>
        <Txt size={12}>{r.info.takenLocal?.replace('T',' ') || day+' · Camera time unavailable'} {r.info.utcOffset||''}</Txt>
        {gps && r.info.latitude!=null && <Txt size={11} color={C.muted}>{r.info.latitude.toFixed(4)}, {r.info.longitude?.toFixed(4)}</Txt>}
        {!!r.status && <Txt size={11} color={r.saved?C.brandDark:C.muted}>{r.status}</Txt>}</View>
      {!r.saved && !busy && <Pressable accessibilityLabel="Remove from selection" hitSlop={8} onPress={()=>setRows(old=>old.filter(x=>x.key!==r.key))}><Ionicons name="close-circle-outline" size={21} color={C.muted}/></Pressable>}
    </View>}/>
    <Modal visible={editMeal!==null} transparent animationType="fade" onRequestClose={()=>setEditMeal(null)}>
      <View style={{flex:1,backgroundColor:'#09261F70',justifyContent:'center',padding:26}}>
        <View style={{backgroundColor:C.white,padding:18,borderRadius:18,gap:4}}>
          <Txt size={18} f={font.bold}>Meal tag</Txt>
          {meta.meals.map((tag:string)=><Pressable key={tag} style={{padding:9}} onPress={()=>{setRows(prev=>prev.map(row=>row.key===editMeal?{...row,info:{...row.info,mealTag:tag}}:row));setEditMeal(null);}}><Txt>{tag}</Txt></Pressable>)}
          <Pressable onPress={()=>setEditMeal(null)} style={{padding:9}}><Txt color={C.brandDark}>Cancel</Txt></Pressable>
        </View>
      </View>
    </Modal>
    {busy && <ActivityIndicator color={C.brand}/>}
    {!!rows.length && <Pressable disabled={busy} style={[action,{margin:14}]} onPress={pending?save:()=>router.back()}><Txt color="white" f={font.bold}>{pending?'Save '+pending+' photo'+(pending===1?'':'s'):'Done'}</Txt></Pressable>}
  </SafeAreaView>;
}
