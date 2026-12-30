import baseRecipes from '../data/recipes.json';
import { detectCategories } from './categories';

const KEYS = {
  RECIPES: 'mealplanner.recipes',
  HISTORY: 'mealplanner.history', // [{ recipeId, date }]
  WEEKS: 'mealplanner.weeks', // saved (confirmed) week plans
  CURRENT_PLAN: 'mealplanner.currentPlan', // in-progress, not yet saved week
  CATEGORY_SCHEMA_VERSION: 'mealplanner.categorySchemaVersion',
};

// Bump when CATEGORY_DEFINITIONS gains a key that existing stored recipes should be
// retroactively tagged with (once only, so manual corrections afterwards aren't undone).
const CURRENT_CATEGORY_SCHEMA_VERSION = 2;

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

// Backfills fields introduced after recipes were first seeded into localStorage.
function migrateRecipe(recipe) {
  let migrated = recipe;
  if (migrated.takeaway === undefined) {
    migrated = { ...migrated, takeaway: migrated.ingredients.length === 0 };
  }
  if (migrated.categories === undefined) {
    migrated = { ...migrated, categories: detectCategories(migrated.name, migrated.ingredients) };
  }
  return migrated;
}

// One-time retroactive tagging for category keys added after recipes were first saved
// (e.g. 'aardappels'), without touching categories the user may have corrected by hand.
function backfillNewCategories(recipes) {
  const version = Number(readJSON(KEYS.CATEGORY_SCHEMA_VERSION, 1));
  if (version >= CURRENT_CATEGORY_SCHEMA_VERSION) return recipes;
  const updated = recipes.map(recipe => {
    const detected = detectCategories(recipe.name, recipe.ingredients);
    const missing = detected.filter(cat => !recipe.categories.includes(cat));
    return missing.length ? { ...recipe, categories: [...recipe.categories, ...missing] } : recipe;
  });
  writeJSON(KEYS.CATEGORY_SCHEMA_VERSION, CURRENT_CATEGORY_SCHEMA_VERSION);
  return updated;
}

export function getRecipes() {
  const stored = readJSON(KEYS.RECIPES, null);
  if (!stored) {
    writeJSON(KEYS.CATEGORY_SCHEMA_VERSION, CURRENT_CATEGORY_SCHEMA_VERSION);
    writeJSON(KEYS.RECIPES, baseRecipes);
    return baseRecipes;
  }
  const migrated = backfillNewCategories(stored.map(migrateRecipe));
  if (JSON.stringify(migrated) !== JSON.stringify(stored)) writeJSON(KEYS.RECIPES, migrated);
  return migrated;
}

export function saveRecipes(recipes) {
  writeJSON(KEYS.RECIPES, recipes);
}

export function addRecipe(recipe) {
  const recipes = getRecipes();
  const nextId = recipes.length ? Math.max(...recipes.map(r => Number(r.id) || 0)) + 1 : 1;
  const newRecipe = { ...recipe, id: nextId };
  const updated = [...recipes, newRecipe];
  saveRecipes(updated);
  return updated;
}

export function updateRecipe(recipeId, changes) {
  const updated = getRecipes().map(r => (r.id === recipeId ? { ...r, ...changes } : r));
  saveRecipes(updated);
  return updated;
}

export function deleteRecipe(recipeId) {
  const updated = getRecipes().filter(r => r.id !== recipeId);
  saveRecipes(updated);
  return updated;
}

export function getHistory() {
  return readJSON(KEYS.HISTORY, []);
}

export function addHistoryEntries(entries) {
  const history = getHistory();
  const updated = [...history, ...entries];
  writeJSON(KEYS.HISTORY, updated);
  return updated;
}

export function getSavedWeeks() {
  return readJSON(KEYS.WEEKS, []);
}

export function saveWeek(week) {
  const weeks = getSavedWeeks();
  const updated = [week, ...weeks];
  writeJSON(KEYS.WEEKS, updated);
  return updated;
}

export function deleteSavedWeek(weekStart) {
  const updated = getSavedWeeks().filter(w => w.weekStart !== weekStart);
  writeJSON(KEYS.WEEKS, updated);
  return updated;
}

export function getCurrentPlan() {
  return readJSON(KEYS.CURRENT_PLAN, null);
}

export function saveCurrentPlan(plan) {
  writeJSON(KEYS.CURRENT_PLAN, plan);
}
