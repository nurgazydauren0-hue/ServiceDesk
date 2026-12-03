import SharedProblemsPage from '../../../components/shared-problems';
import { localizedMetadata } from '../../../lib/request-language';

export const generateMetadata = localizedMetadata('Общие проблемы');
export default function Page() {
  return <SharedProblemsPage />;
}
