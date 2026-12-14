import { redirect } from 'next/navigation';

// 관리자 첫 화면은 글 목록이다 (지시서 M3-11 규약 1, M3 결정 5). OAuth 콜백이 /admin에 도착해도 목록으로 보낸다.
export default function AdminHomePage(): never {
  redirect('/admin/posts');
}
