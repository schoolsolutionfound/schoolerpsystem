import { Redirect } from 'expo-router';

/** Feedback lives in the student home shell so it keeps the shared header and footer. */
export default function StudentFeedbackRoute() {
  return <Redirect href={{ pathname: '/(student)/home', params: { tab: 'feedback' } }} />;
}
