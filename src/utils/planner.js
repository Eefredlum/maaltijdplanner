import { getCurrentSeason, isSeasonEligible } from './seasons';
import { daysBetween } from './dates';
import { CATEGORY_WEEKLY_LIMITS } from './categories';

const NORMAL_NO_REPEAT_DAYS = 14; // geen herhaling binnen 2 weken
const SPECIAL_NO_REPEAT_DAYS = 28; // speciale gerechten max 1x per 4 weken
const ALLOWED_TAKEAWAY_WEEKDAYS = [4, 5, 6]; // Date.getDay(): donderdag, vrijdag, zaterdag

function wasRecentlyUsed(recipe, date, history) {
  const threshold = recipe.special ? SPECIAL_NO_REPEAT_DAYS : NORMAL_NO_REPEAT_DAYS;
  return history.some(
    entry => entry.recipeId === recipe.id && daysBetween(entry.date, date) < threshold
  );
}

// Would adding this recipe push any of its categories (kip/pasta/rijst) over the weekly limit?
function exceedsCategoryLimits(recipe, categoryCounts) {
  return (recipe.categories || []).some(
    cat => CATEGORY_WEEKLY_LIMITS[cat] !== undefined && (categoryCounts[cat] || 0) >= CATEGORY_WEEKLY_LIMITS[cat]
  );
}

function filterRecipes(recipes, { date, isSportDay, history, excludeIds, specialUsedThisWeek, categoryCounts, adjacentCategories, ignoreSeason, ignoreHistory, ignoreSport }) {
  const currentSeason = getCurrentSeason(new Date(date));
  const weekday = new Date(date).getDay();
  return recipes.filter(recipe => {
    if (excludeIds.has(recipe.id)) return false;
    // Hard rules, never relaxed: afhaalmaaltijden alleen op donderdag/vrijdag/zaterdag,
    // max 1 speciaal per week, max N keer per week per categorie, nooit dezelfde categorie
    // (kip/pasta/rijst/aardappels) twee dagen achter elkaar.
    if (recipe.takeaway && !ALLOWED_TAKEAWAY_WEEKDAYS.includes(weekday)) return false;
    if (recipe.special && specialUsedThisWeek) return false;
    if (exceedsCategoryLimits(recipe, categoryCounts)) return false;
    if ((recipe.categories || []).some(cat => adjacentCategories.has(cat))) return false;
    if (!ignoreSeason && !isSeasonEligible(recipe.season, currentSeason)) return false;
    if (!ignoreHistory && wasRecentlyUsed(recipe, date, history)) return false;
    if (!ignoreSport && isSportDay && !recipe.sportMeal) return false;
    return true;
  });
}

function pickRandom(list) {
  if (list.length === 0) return null;
  return list[Math.floor(Math.random() * list.length)];
}

// Tries progressively relaxed constraint sets so a suggestion is (almost) always found.
export function pickMealForDay({ date, isSportDay, recipes, history, excludeIds, specialUsedThisWeek = false, categoryCounts = {}, adjacentCategories = new Set() }) {
  const attempts = isSportDay
    ? [
        { ignoreSeason: false, ignoreHistory: false, ignoreSport: false },
        { ignoreSeason: false, ignoreHistory: true, ignoreSport: false },
        { ignoreSeason: true, ignoreHistory: false, ignoreSport: false },
        { ignoreSeason: true, ignoreHistory: true, ignoreSport: false },
        { ignoreSeason: false, ignoreHistory: false, ignoreSport: true },
        { ignoreSeason: false, ignoreHistory: true, ignoreSport: true },
        { ignoreSeason: true, ignoreHistory: false, ignoreSport: true },
        { ignoreSeason: true, ignoreHistory: true, ignoreSport: true },
      ]
    : [
        { ignoreSeason: false, ignoreHistory: false, ignoreSport: true },
        { ignoreSeason: false, ignoreHistory: true, ignoreSport: true },
        { ignoreSeason: true, ignoreHistory: false, ignoreSport: true },
        { ignoreSeason: true, ignoreHistory: true, ignoreSport: true },
      ];

  for (const attempt of attempts) {
    const candidates = filterRecipes(recipes, { date, isSportDay, history, excludeIds, specialUsedThisWeek, categoryCounts, adjacentCategories, ...attempt });
    const recipe = pickRandom(candidates);
    if (recipe) {
      const relaxed = [];
      if (attempt.ignoreSeason) relaxed.push('seizoen genegeerd');
      if (attempt.ignoreHistory) relaxed.push('herhalingsregel genegeerd');
      if (isSportDay && attempt.ignoreSport) relaxed.push('sportmaaltijd-eis genegeerd');
      return { recipe, relaxed };
    }
  }
  return { recipe: null, relaxed: [] };
}

export function generateWeekPlan({ weekDays, sportDayMap, recipes, history }) {
  const excludeIds = new Set();
  let specialUsedThisWeek = false;
  const categoryCounts = {};
  let previousCategories = new Set();
  return weekDays.map(day => {
    const isSportDay = !!sportDayMap[day.isoDate];
    const { recipe, relaxed } = pickMealForDay({
      date: day.date,
      isSportDay,
      recipes,
      history,
      excludeIds,
      specialUsedThisWeek,
      categoryCounts,
      adjacentCategories: previousCategories,
    });
    previousCategories = new Set(recipe ? recipe.categories || [] : []);
    if (recipe) {
      excludeIds.add(recipe.id);
      if (recipe.special) specialUsedThisWeek = true;
      (recipe.categories || []).forEach(cat => {
        categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
      });
    }
    return { ...day, isSportDay, recipe, relaxed };
  });
}

// `otherDays`: the other days of this same week, each as { isoDate, recipe }.
export function rerollDay({ day, sportDayMap, recipes, history, otherDays }) {
  const isSportDay = !!sportDayMap[day.isoDate];
  const plannedOtherDays = otherDays.filter(d => d.recipe);
  const excludeIds = new Set(plannedOtherDays.map(d => d.recipe.id));
  if (day.recipe) excludeIds.add(day.recipe.id);
  const specialUsedThisWeek = plannedOtherDays.some(d => d.recipe.special);
  const categoryCounts = {};
  plannedOtherDays.forEach(d => {
    (d.recipe.categories || []).forEach(cat => {
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
    });
  });
  const adjacentCategories = new Set();
  plannedOtherDays
    .filter(d => daysBetween(d.isoDate, day.isoDate) === 1)
    .forEach(d => (d.recipe.categories || []).forEach(cat => adjacentCategories.add(cat)));
  return pickMealForDay({ date: day.date, isSportDay, recipes, history, excludeIds, specialUsedThisWeek, categoryCounts, adjacentCategories });
}
