import PersonProfilePage from '../../../../components/person-profile';
import { localizedMetadata } from '../../../../lib/request-language';

export const generateMetadata = localizedMetadata('Профиль сотрудника');
export default async function Page({ params }) {
  const { id } = await params;
  return <PersonProfilePage id={id} />;
}
