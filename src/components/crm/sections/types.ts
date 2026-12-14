/** Extra permission flags passed from the server page to the inquiry-detail sections. */
export type XPerms = {
  admin: boolean;
  ptpView: boolean; ptpManage: boolean;
  callsView: boolean; callsManage: boolean;
  visitsView: boolean; visitsAssign: boolean; visitsRecord: boolean;
  casesView: boolean; caseUpdate: boolean; caseApprove: boolean;
  bankView: boolean; bankManage: boolean; bankViewFull: boolean;
  loansView: boolean; loansManage: boolean; extendRequest: boolean; extendApprove: boolean;
  payView: boolean; payVerify: boolean; payReverse: boolean;
  appEdit: boolean; appApprove: boolean;
};
