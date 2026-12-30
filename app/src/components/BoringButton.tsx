import './boring.css'

// Modo "Boring": la interfaz anterior, plana y clara. Todo el cambio es CSS
// sobre <html data-boring>; aquí solo se prende, se apaga y se recuerda.
const KEY = 'boring'
try {
  if (localStorage.getItem(KEY) === '1') document.documentElement.setAttribute('data-boring', '')
} catch { /* almacenamiento no disponible */ }

export default function BoringButton({ className }: { className: string }) {
  return (
    <button
      type="button"
      className={`${className} boring-btn`}
      onClick={() => localStorage.setItem(KEY, document.documentElement.toggleAttribute('data-boring') ? '1' : '0')}
    >
      <span className="w-4 text-center leading-none" aria-hidden="true">🥱</span>
      Modo Boring
    </button>
  )
}
