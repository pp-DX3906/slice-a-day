export function openShelfStorage() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('day-by-slice-shelf', 1);
    request.onupgradeneeded = () => {
      const cakes = request.result.createObjectStore('cakes', { keyPath: 'id' });
      cakes.createIndex('slot', 'slotId', { unique: true });
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();

      function transact(mode, action) {
        return new Promise((resolve, reject) => {
          const transaction = database.transaction('cakes', mode);
          const operation = action(transaction.objectStore('cakes'));
          transaction.oncomplete = () => resolve(operation.result);
          transaction.onabort = () => reject(operation.error ?? transaction.error);
        });
      }

      resolve({
        read: () => transact('readonly', store => store.getAll()),
        save: entry => transact('readwrite', store => store.put(entry)),
        remove: id => transact('readwrite', store => store.delete(id)),
      });
    };
    request.onerror = () => reject(request.error);
  });
}
