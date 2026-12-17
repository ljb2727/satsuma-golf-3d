import './style.css';

const resort = new URLSearchParams(location.search).get('resort');
if (resort === 'akamizu' || resort === 'satsuma') {
  document.querySelector('#intro')?.remove();
  document.querySelector('#app')?.removeAttribute('hidden');
  import('./main');
}
