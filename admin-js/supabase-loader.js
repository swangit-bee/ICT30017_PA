// supabase-loader.js

/**
 * Load data from a Supabase table.
 * @param {string} table - Table name (e.g., 'menu', 'employees', 'orders')
 * @param {array|object} fallback - Fallback data if loading fails
 * @param {function} callback - Called with fetched data
 */
async function loadData(table, fallback, callback) {
  try {
    const { data, error } = await supabase.from(table).select('*');

    if (error) {
      throw error;
    }

    console.info(`[Supabase] ✓ Loaded ${table}: ${data.length} records`);
    if (callback) callback(data || fallback);
  } catch (error) {
    console.error(`[Supabase] Error loading ${table}:`, error.message);
    if (callback) callback(fallback);
  }
}

/**
 * Watch a table for real-time changes.
 * @param {string} table - Table name
 * @param {function} callback - Called whenever data changes
 */
function watchData(table, callback) {
  // Supabase v2 API uses a different subscription syntax
  const subscription = supabaseClient
    .channel(`${table}_changes`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: table },
      (payload) => {
        console.info(`[Supabase] 📡 Real-time update on '${table}'`);
        // Re-fetch the entire table to get updated data
        loadData(table, null, callback);
      }
    )
    .subscribe();

  // Store subscription ID for cleanup if needed
  window[`${table}_subscription`] = subscription;
  console.info(`[Supabase] 👁️ Watching table: '${table}'`);

  return subscription;
}

/**
 * Insert a new record into a table.
 * @param {string} table - Table name
 * @param {object} data - Record to insert
 * @param {function} callback - Called with success/failure
 */
async function insertData(table, data, callback) {
  try {
    const { data: insertedData, error } = await supabase.from(table).insert([data]);

    if (error) {
      throw error;
    }

    console.info(`[Supabase] ✓ Inserted into ${table}:`, insertedData);
    if (callback) callback(true, insertedData);
  } catch (error) {
    console.error(`[Supabase] Error inserting into ${table}:`, error.message);
    if (callback) callback(false, error);
  }
}

/**
 * Update a record in a table.
 * @param {string} table - Table name
 * @param {string|number} id - Record ID
 * @param {object} data - Updated data
 * @param {function} callback - Called with success/failure
 */
async function updateData(table, id, data, callback) {
  try {
    // Determine the ID column based on table
    const idColumn = table === 'employees' ? 'id' : table === 'menu' ? 'id' : 'id';

    const { data: updatedData, error } = await supabase
      .from(table)
      .update(data)
      .eq(idColumn, id);

    if (error) {
      throw error;
    }

    console.info(`[Supabase] ✓ Updated ${table} (ID: ${id}):`, updatedData);
    if (callback) callback(true, updatedData);
  } catch (error) {
    console.error(`[Supabase] Error updating ${table}:`, error.message);
    if (callback) callback(false, error);
  }
}

/**
 * Delete a record from a table.
 * @param {string} table - Table name
 * @param {string|number} id - Record ID
 * @param {function} callback - Called with success/failure
 */
async function deleteData(table, id, callback) {
  try {
    const idColumn = table === 'employees' ? 'id' : table === 'menu' ? 'id' : 'id';

    const { error } = await supabase.from(table).delete().eq(idColumn, id);

    if (error) {
      throw error;
    }

    console.info(`[Supabase] ✓ Deleted from ${table} (ID: ${id})`);
    if (callback) callback(true);
  } catch (error) {
    console.error(`[Supabase] Error deleting from ${table}:`, error.message);
    if (callback) callback(false, error);
  }
}

console.info('[Supabase Loader] Initialized.');
