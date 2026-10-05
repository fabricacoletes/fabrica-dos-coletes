import { COMPANY_LOGO_DATA_URI } from "@/lib/company-logo";

export default function CompanyLogo({className=""}:{className?:string}){
  return <img className={className} src={COMPANY_LOGO_DATA_URI} alt="Logo"/>;
}
