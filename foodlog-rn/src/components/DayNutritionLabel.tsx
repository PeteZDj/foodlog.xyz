import React, {useMemo} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {FoodItem,Goals} from '@/data/types';
import {C} from '@/theme';
import {longDate} from '@/util';
import type {Detail} from './DiaryDetails';

const {labelValues}: {labelValues:(entry:FoodItem)=>Record<string,number>} = require('@/data/label-nutrients.cjs');
type Row={key:string;name:string;unit:string;dv?:number;indent?:number;bold?:boolean;detail?:Detail};
const rows:Row[]=[
  {key:'fat',name:'Total Fat',unit:'g',dv:78,bold:true,detail:'fat'},
  {key:'saturatedFat',name:'Saturated Fat',unit:'g',dv:20,indent:1},
  {key:'transFat',name:'Trans Fat',unit:'g',indent:1},
  {key:'cholesterol',name:'Cholesterol',unit:'mg',dv:300,bold:true},
  {key:'sodium',name:'Sodium',unit:'mg',dv:2300,bold:true,detail:'sodium'},
  {key:'carbs',name:'Total Carbohydrate',unit:'g',dv:275,bold:true,detail:'carbs'},
  {key:'fiber',name:'Dietary Fiber',unit:'g',dv:28,indent:1,detail:'fiber'},
  {key:'sugars',name:'Total Sugars',unit:'g',indent:1,detail:'sugar'},
  {key:'addedSugars',name:'Added Sugars',unit:'g',dv:50,indent:2},
  {key:'protein',name:'Protein',unit:'g',bold:true,detail:'protein'},
  {key:'vitaminD',name:'Vitamin D',unit:'mcg',dv:20},
  {key:'calcium',name:'Calcium',unit:'mg',dv:1300},
  {key:'iron',name:'Iron',unit:'mg',dv:18},
  {key:'potassium',name:'Potassium',unit:'mg',dv:4700},
];
const macros=[
  {key:'protein',name:'Protein',color:C.protein},{key:'carbs',name:'Carbs',color:C.carbs},
  {key:'fat',name:'Fat',color:C.fat},{key:'fiber',name:'Fiber',color:C.fiber},
] as const;
const round=(value:number)=>String(Math.round(value*10)/10);
type Props={items:FoodItem[];date:string;goals:Goals;onDetail?:(value:Detail)=>void};
export function DayNutritionLabel({items,date,goals,onDetail}:Props){
  const totals=useMemo(()=>{
    const result:Record<string,number>={calories:0};
    rows.forEach(r=>{result[r.key]=0;});
    for(const item of items){
      const values=labelValues(item);
      for(const key of Object.keys(result)) result[key]+=(Number(values[key])||0)*(item.servings||1);
    }
    return result;
  },[items]);
  return <View style={s.sheet}>
    <Text accessibilityRole="header" style={s.title}>Nutrition Facts</Text>
    <View style={s.day}><Text style={s.heavy}>Day total</Text><Text style={s.text}>{longDate(date)} · {items.length} {items.length===1?'entry':'entries'}</Text></View>
    <View style={s.rule}/>
    <Text style={s.caption}>Amount logged</Text>
    <Pressable disabled={!onDetail} onPress={()=>onDetail?.('calories')} style={s.calories}>
      <Text style={s.calLabel}>Calories</Text><Text style={s.amount}>{Math.round(totals.calories)}</Text>
    </Pressable>
    <Text style={[s.caption,{textAlign:'right'}]}>% Daily Value*</Text>
    {rows.map(r=>{
      const value=totals[r.key];
      return <Pressable key={r.key} disabled={!onDetail || !r.detail} onPress={()=>r.detail && onDetail?.(r.detail)}
        style={[s.row,{paddingLeft:(r.indent||0)*12,borderTopWidth:r.key==='vitaminD'?6:StyleSheet.hairlineWidth}]}>
        <Text style={[s.text,{flex:1}]}><Text style={r.bold?s.heavy:undefined}>{r.name}</Text> {round(value)} {r.unit}</Text>
        {r.dv && <Text style={s.heavy}>{Math.round(value/r.dv*100)}%</Text>}
      </Pressable>;
    })}
    <Text style={s.foot}>* Daily Values use a 2,000-calorie reference diet. Missing micronutrient amounts are estimated from the foods logged.</Text>
    <Text style={s.caption}>Your macro goals</Text>
    <View style={{flexDirection:'row',gap:6,marginTop:4}}>
      {macros.map(m=>{
        const fraction=goals[m.key]>0?Math.min(1,Math.max(0,totals[m.key]/goals[m.key])):0;
        return <Pressable key={m.key} disabled={!onDetail} accessibilityLabel={m.name+', '+round(totals[m.key])+' of '+goals[m.key]+' grams'} onPress={()=>onDetail?.(m.key)} style={s.tile}>
          <View style={s.track}><View style={{height:fraction*32,backgroundColor:m.color}}/></View>
          <View style={{flex:1}}><Text style={s.macro}>{m.name}</Text><Text style={s.quantity}>{round(totals[m.key])} g</Text></View>
        </Pressable>;
      })}
    </View>
  </View>;
}
const s=StyleSheet.create({
  sheet:{backgroundColor:'#fff',borderWidth:1,borderColor:'#151515',borderRadius:6,padding:11},
  title:{fontSize:32,fontWeight:'900',letterSpacing:-1.4,lineHeight:38,color:'#080808',includeFontPadding:false},
  day:{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',gap:3},
  text:{fontSize:13,color:'#111'},heavy:{fontSize:13,fontWeight:'800',color:'#111'},
  rule:{height:7,backgroundColor:'#111',marginTop:4},caption:{fontWeight:'700',fontSize:11,color:'#171717',marginVertical:2},
  calories:{flexDirection:'row',justifyContent:'space-between',alignItems:'baseline',borderBottomWidth:4,borderColor:'#111'},
  amount:{fontSize:31,color:'#101010',fontWeight:'900'},calLabel:{fontSize:23,fontWeight:'900',color:'#111'},
  row:{borderColor:'#333',flexDirection:'row',alignItems:'center',paddingVertical:3,gap:8},
  foot:{fontSize:10,color:'#333',borderTopWidth:2,borderColor:'#111',paddingTop:5,marginBottom:7},
  tile:{flex:1,flexDirection:'row',alignItems:'center',gap:4,minHeight:42},track:{width:6,height:32,borderRadius:3,backgroundColor:'#e6ede9',overflow:'hidden',justifyContent:'flex-end'},
  macro:{color:'#273d31',fontWeight:'700',fontSize:11},quantity:{color:'#28382c',fontSize:11},
});
