import { Redirect } from 'expo-router';

/** Lives in the student home shell so it keeps the shared header and footer. */
export default function CampusFeedbackRoute() {
  return <Redirect href={{ pathname: '/(student)/home', params: { tab: 'campus-feedback' } }} />;
}
