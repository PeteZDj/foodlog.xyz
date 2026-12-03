import { Modal, Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DayEntry, Goals, MealName, totalsOf } from '@/data/types';
import { C, font, MEALS } from '@/theme';
import { longDate, num } from '@/util';
import { Txt } from '@/ui';

const labels = {calories:'Daily energy', protein:'Protein', carbs:'Carbohydrates', fat:'Fat', fiber:'Fiber', sugar:'Sugar', sodium:'Sodium'} as const;
type Nutrient = keyof typeof labels;
export type Detail = Nutrient | MealName | 'water' | 'facts';
const unit = (key:Nutrient)=>key==='calories'?'kcal':key==='sodium'?'mg':'g';

function Line({name,value}:{name:string;value:string}){
  return <View style={{flexDirection:'row',alignItems:'center',gap:12,borderTopWidth:1,borderColor:C.line,paddingVertical:10}}>
    <Txt style={{flex:1}} color={C.textSub}>{name}</Txt><Txt f={font.bodyBold}>{value}</Txt>
  </View>;
}
export function DiaryDetails({detail,day,date,goals,close}:{detail:Detail;day:DayEntry;date:string;goals:Goals;close:()=>void}){
  const totals=totalsOf(day.items);
  const isMeal=MEALS.includes(detail as MealName);
  const nutrient:Nutrient=Object.prototype.hasOwnProperty.call(labels,detail)?detail as Nutrient:'calories';
  const title=isMeal?detail:detail==='facts'?'Nutrition Facts':detail==='water'?'Hydration':labels[nutrient];
  const target=nutrient in goals?goals[nutrient as keyof Goals]:undefined;
  const items=isMeal?day.items.filter(it=>it.meal===detail):day.items;
  return <Modal transparent animationType="slide" onRequestClose={close}>
    <View style={{flex:1,justifyContent:'flex-end',backgroundColor:'#05291E70'}}>
      <Pressable style={{position:'absolute',inset:0}} accessibilityLabel="Close details" onPress={close}/>
      <View style={{borderTopLeftRadius:24,borderTopRightRadius:24,backgroundColor:C.white,padding:20,paddingBottom:32,maxHeight:'82%'}}>
        <View style={{flexDirection:'row',alignItems:'center',gap:10,marginBottom:12}}>
          <View style={{flex:1}}><Txt size={12} color={C.muted}>{longDate(date)}</Txt><Txt size={25} f={font.black}>{title}</Txt></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close details" onPress={close} style={{padding:10}}><Ionicons name="close" size={22} color={C.ink}/></Pressable>
        </View>
        <ScrollView>
          {detail==='facts'?<>
            <Txt color={C.muted} size={12}>Estimated totals for {totals.items} logged food entries</Txt>
            <View style={{height:5,backgroundColor:C.ink,marginVertical:5}}/>
            {Object.entries(labels).map(([key,name])=><Line key={key} name={key==='calories'?'Calories':name} value={num(totals[key as Nutrient])+' '+unit(key as Nutrient)}/>)}
          </>:detail==='water'?<>
            <Line name="Glasses logged" value={num(day.water)}/><Line name="Daily goal" value={num(goals.water)}/>
            <Line name="Glasses remaining" value={num(Math.max(0,goals.water-day.water))}/>
          </>:<>
            <Line name={isMeal?'Meal total':'Logged total'} value={num(totalsOf(items)[nutrient])+' '+unit(nutrient)}/>
            {!isMeal && target!==undefined && <Line name="Your daily goal" value={num(target)+' '+unit(nutrient)}/>}
            {detail==='calories' ? MEALS.map(meal=><Line key={meal} name={meal} value={num(totalsOf(items.filter(i=>i.meal===meal)).calories)+' kcal'}/>) :
              items.map((it,i)=><Line key={it.entryId||it.id||i} name={it.name} value={it[nutrient]===undefined?'Unavailable':num((it[nutrient]||0)*(it.servings||1))+' '+unit(nutrient)}/>)}
            {!items.length && <Txt color={C.muted}>No foods logged for this {isMeal?'meal':'day'} yet.</Txt>}
          </>}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}
