import { redirect } from 'next/navigation';

// 이전 주소. 기술스택이 About용·프로젝트용으로 나뉘어 About 화면으로 보낸다(지시서 M4-09c 규약 7).
export default function AdminTechStacksPage() {
  redirect('/admin/tech-stacks/about');
}
