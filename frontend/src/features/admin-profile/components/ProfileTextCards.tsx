import { FormField } from '@/components/admin/FormField';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import type { ScalarField } from '../lib/profile-field-order';
import type { ProfileFormErrors, ProfileFormInput } from '../lib/profile-form';
import { MESSAGES } from '../lib/profile-messages';

const SHORT_TEXTAREA_ROWS = 3;
const BIO_TEXTAREA_ROWS = 8;

type TextCardProps = {
  idOf: (field: ScalarField) => string;
  form: ProfileFormInput;
  errors: ProfileFormErrors;
  onChange: (field: ScalarField, value: string) => void;
};

/** 기본 정보 카드: 이름·직함(카드 안쪽 폭이 480 이상이면 두 열), 이메일. */
export function BasicInfoCard({ idOf, form, errors, onChange }: TextCardProps) {
  return (
    <PanelCard title="기본 정보">
      <div className="@container flex flex-col gap-4">
        <div className="grid gap-4 @min-[480px]:grid-cols-2">
          <FormField
            id={idOf('name')}
            label="이름"
            value={form.name}
            error={errors.name}
            onChange={(value) => onChange('name', value)}
          />
          <FormField
            id={idOf('title')}
            label="직함"
            value={form.title}
            error={errors.title}
            onChange={(value) => onChange('title', value)}
          />
        </div>
        <FormField
          id={idOf('email')}
          label="이메일"
          inputMode="email"
          value={form.email}
          error={errors.email}
          onChange={(value) => onChange('email', value)}
        />
      </div>
    </PanelCard>
  );
}

/** 소개 카드: Hero 헤드라인, 소개문, Bio. */
export function IntroCard({ idOf, form, errors, onChange }: TextCardProps) {
  return (
    <PanelCard title="소개">
      <FormField
        id={idOf('headline')}
        label="Hero 헤드라인"
        rows={SHORT_TEXTAREA_ROWS}
        value={form.headline}
        error={errors.headline}
        help={MESSAGES.headlineHelp}
        onChange={(value) => onChange('headline', value)}
      />
      <FormField
        id={idOf('intro')}
        label="소개문"
        rows={SHORT_TEXTAREA_ROWS}
        value={form.intro}
        error={errors.intro}
        help={MESSAGES.introHelp}
        onChange={(value) => onChange('intro', value)}
      />
      <FormField
        id={idOf('bio')}
        label="Bio"
        rows={BIO_TEXTAREA_ROWS}
        value={form.bio}
        error={errors.bio}
        help={MESSAGES.bioHelp}
        onChange={(value) => onChange('bio', value)}
      />
    </PanelCard>
  );
}
