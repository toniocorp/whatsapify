import { redirect } from 'react-router';

export function loader({ request }: { request: Request }) {
  return redirect(`/rewind/intro${new URL(request.url).search}`);
}

export default function RewindIndex() {
  return null;
}
