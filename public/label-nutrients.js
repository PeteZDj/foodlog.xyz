/* Per-serving nutrition for diary labels. Explicit measurements take precedence over category estimates. */
(function () {
  function estimatedMicros(category, calories, fat, carbs, fiber) {
    const profiles = {
      Fruit: { sodium: 3, sugars: carbs * .65, potassium: 260, vitaminC: 22, vitaminA: 25, calcium: 20, iron: .4 },
      Vegetables: { sodium: 45, sugars: carbs * .25, potassium: 360, vitaminC: 28, vitaminA: 190, calcium: 55, iron: 1.2 },
      Protein: { sodium: 110, cholesterol: 65, potassium: 380, iron: 1.5, vitaminD: 1.2, saturatedFat: fat * .28 },
      Dairy: { sodium: 120, cholesterol: 25, calcium: 260, potassium: 280, vitaminD: 2.2, sugars: carbs * .75, saturatedFat: fat * .58 },
      Grains: { sodium: 80, sugars: carbs * .06, iron: 1.8, calcium: 35, potassium: 110, saturatedFat: fat * .18 },
      Legumes: { sodium: 12, sugars: carbs * .06, iron: 3.2, calcium: 70, potassium: 610, saturatedFat: fat * .12 },
      Nuts: { sodium: 2, sugars: carbs * .08, iron: 1.4, calcium: 75, potassium: 220, saturatedFat: fat * .12 },
      Drink: { sodium: 45, sugars: carbs * .7, calcium: 90, potassium: 140, vitaminD: .5, saturatedFat: fat * .45 },
      Meal: { sodium: 640, sugars: carbs * .12, addedSugars: carbs * .04, cholesterol: 45, calcium: 120, iron: 2.8, potassium: 560, vitaminC: 10, vitaminA: 80, saturatedFat: fat * .32 },
      Breakfast: { sodium: 260, sugars: carbs * .18, addedSugars: carbs * .05, cholesterol: 25, calcium: 120, iron: 2.1, potassium: 380, saturatedFat: fat * .28 },
      Snack: { sodium: 130, sugars: carbs * .28, addedSugars: carbs * .16, calcium: 35, iron: 1, potassium: 150, saturatedFat: fat * .3 },
      Fats: { sodium: 0, saturatedFat: fat * .42 }
    };
    return { saturatedFat: fat * .25, transFat: 0, cholesterol: 0, sodium: 40, sugars: carbs * .1, addedSugars: 0, vitaminD: 0, calcium: 25, iron: .7, potassium: 180, vitaminA: 20, vitaminC: 0, ...(profiles[category] || {}) };
  }

  function labelValues(food) {
    const amounts = estimatedMicros(food.category,food.calories||0,food.fat||0,food.carbs||0,food.fiber||0);
    for(const [key,value] of Object.entries(food))if(value!==undefined && value!==null)amounts[key]=value;
    amounts.sugars = food.sugars ?? food.sugar ?? amounts.sugars;
    amounts.saturatedFat = food.saturatedFat ?? food.satFat ?? amounts.saturatedFat;
    return amounts;
  }
  const api={estimatedMicros,labelValues};
  if(typeof module==='object' && module.exports)module.exports=api;
  else globalThis.FoodLogNutrients=api;
})();
