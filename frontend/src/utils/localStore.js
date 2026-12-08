export function readAccountList(userId, listName) {
  if (!userId) return [];
  try {
    const value = JSON.parse(localStorage.getItem(`naviguard_${listName}_${userId}`) || '[]');
    return Array.isArray(value) ? value : [];
  } catch (error) {
    console.warn(`Could not read saved ${listName}:`, error);
    return [];
  }
}

export function writeAccountList(userId, listName, value) {
  if (!userId) return false;
  try {
    localStorage.setItem(`naviguard_${listName}_${userId}`, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn(`Could not save ${listName} locally:`, error);
    return false;
  }
}
