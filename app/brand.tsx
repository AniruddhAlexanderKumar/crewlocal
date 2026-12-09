import Image from 'next/image';
import Link from 'next/link';

export function Brand({ publicHeader = false }: { publicHeader?: boolean }) {
  return <Link href="/" className={publicHeader ? 'brand landing-brand' : 'brand'}>
    <Image src="/crew-mark.svg" width={40} height={40} alt="" className="brand-mark" />
    <span>The Crew <strong>People</strong></span>
  </Link>;
}
