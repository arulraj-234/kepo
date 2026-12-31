export function UserAvatar({
  avatarUrl,
  label,
  sizeClass = 'w-16 h-16 text-xl',
}: {
  avatarUrl?: string;
  label: string;
  sizeClass?: string;
}) {
  const initial = (label.trim()[0] || 'K').toUpperCase();
  const src = avatarUrl || '';
  if (src.startsWith('monogram:#')) {
    const color = src.slice('monogram:'.length);
    const isLight = color.toLowerCase() === '#f4f4f5' || color.toLowerCase() === '#eab308';
    return (
      <div
        className={`${sizeClass} rounded-full flex items-center justify-center font-black shrink-0 border border-white/15 shadow-sm select-none`}
        style={{ backgroundColor: color, color: isLight ? '#0a0a0a' : '#ffffff' }}
      >
        {initial}
      </div>
    );
  }
  if (src.startsWith('data:image/') || src.startsWith('http://') || src.startsWith('https://')) {
    return (
      <img
        src={src}
        alt={label}
        className={`${sizeClass} rounded-full object-cover shrink-0 border border-white/15 shadow-sm bg-white/[0.06]`}
      />
    );
  }
  return (
    <div className={`${sizeClass} rounded-full bg-white text-black flex items-center justify-center font-black shrink-0 select-none`}>
      {initial}
    </div>
  );
}
