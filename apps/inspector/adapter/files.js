export const {Adapter} = await (
  nicotine.platform === 'android' ? import('./files-android.js') :
  nicotine.platform === 'ios' ? import('../../../js/nicotine/console/adapter.js') :
  nicotine.platform === 'linux' ? import('../../../js/nicotine/console/adapter.js') :
  nicotine.platform === 'macos' ? import('../../../js/nicotine/console/adapter.js') :
  nicotine.platform === 'windows' ? import('../../../js/nicotine/console/adapter.js') :
  Promise.reject(new Error('Unsupported operating system: ' + nicotine.platform))
);
