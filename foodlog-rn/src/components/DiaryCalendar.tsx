import React,{useState} from 'react';
import {Modal,Pressable,View} from 'react-native';
import {dateKey,todayKey} from '@/util';
import {C,font} from '@/theme';
import {Txt} from '@/ui';

type Props={selected:string;kcal:(key:string)=>number|null;choose:(key:string)=>void;close:()=>void};
export function DiaryCalendar({selected,kcal,choose,close}:Props){
  const [month,setMonth]=useState(()=>new Date(selected.slice(0,7)+'-01T12:00:00'));
  const today=todayKey(), year=month.getFullYear(), m=month.getMonth();
  const shift=(n:number)=>setMonth(new Date(year,m+n,1,12));
  const leading=(month.getDay()+6)%7, days=new Date(year,m+1,0).getDate();
  return <Modal transparent animationType="fade" onRequestClose={close}>
    <View style={{flex:1,justifyContent:'center',padding:16,backgroundColor:'#09261F70'}}>
      <Pressable accessibilityLabel="Close calendar" style={{position:'absolute',inset:0}} onPress={close}/>
      <View style={{borderRadius:22,backgroundColor:C.card,padding:14,width:'100%',maxWidth:410,alignSelf:'center',gap:8}}>
        <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
          <Pressable accessibilityLabel="Previous month" onPress={()=>shift(-1)} style={{padding:10}}><Txt size={22}>‹</Txt></Pressable>
          <Txt f={font.bold} size={18}>{month.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</Txt>
          <Pressable accessibilityLabel="Next month" disabled={dateKey(month).slice(0,7)>=today.slice(0,7)} onPress={()=>shift(1)} style={{padding:10}}><Txt size={22} color={dateKey(month).slice(0,7)>=today.slice(0,7)?C.muted2:C.ink}>›</Txt></Pressable>
        </View>
        <View style={{flexDirection:'row'}}>{['M','T','W','T','F','S','S'].map((s,i)=><View key={i} style={{flex:1,alignItems:'center'}}><Txt size={11} color={C.muted}>{s}</Txt></View>)}</View>
        {Array.from({length:Math.ceil((leading+days)/7)},(_,week)=><View key={week} style={{flexDirection:'row'}}>{Array.from({length:7},(_,i)=>{
          const n=week*7+i-leading+1;
          if(n<1||n>days)return <View key={i} style={{flex:1}}/>;
          const key=dateKey(new Date(year,m,n,12)), value=kcal(key), on=key===selected, future=key>today;
          return <Pressable key={i} disabled={future} accessibilityLabel={key+(value===null?', no entries':', '+Math.round(value)+' calories')} onPress={()=>choose(key)}
            style={{flex:1,minHeight:42,alignItems:'center',justifyContent:'center',borderRadius:11,backgroundColor:on?C.brandDark:value!==null?C.brandTint:C.card}}>
            <Txt f={font.bold} size={14} color={on?C.white:future?C.muted2:C.ink}>{n}</Txt>
            <Txt size={9} color={on?C.white:C.brandDark}>{value!==null?Math.round(value):' '}</Txt>
          </Pressable>;})}</View>)}
        <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',borderTopWidth:1,borderColor:C.line,paddingTop:8}}>
          <Txt color={C.muted} size={12}>Daily totals in kcal</Txt>
          <Pressable onPress={()=>choose(today)} style={{padding:8}}><Txt f={font.bold} color={C.brandDark}>Today</Txt></Pressable>
        </View>
      </View>
    </View>
  </Modal>;
}
