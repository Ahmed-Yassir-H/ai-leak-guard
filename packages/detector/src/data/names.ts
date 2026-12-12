// Word lists for the rule based name detector. Deliberately left out: first
// names that are also everyday English words (Will, May, June, Grace, Hope,
// Joy, Bill, Rose, Summer, Winter, Hunter...), because "Will Smith said" is
// rarer in prompts than "Will this work". The on device model covers those.

const words = (s: string) => s.trim().split(/\s+/);

const ENGLISH = words(`
James John Robert Michael William David Richard Joseph Thomas Charles Christopher Daniel Matthew Anthony Mark
Donald Steven Paul Andrew Joshua Kenneth Kevin Brian George Timothy Ronald Edward Jason Jeffrey Ryan Jacob Gary
Nicholas Eric Jonathan Stephen Larry Justin Scott Brandon Benjamin Samuel Gregory Alexander Frank Patrick Raymond
Jack Dennis Jerry Tyler Aaron Adam Nathan Henry Douglas Zachary Peter Kyle Ethan Walter Noah Jeremy Christian
Keith Roger Terry Gerald Harold Sean Austin Carl Arthur Lawrence Dylan Jesse Jordan Bryan Billy Bruce Gabriel
Logan Albert Alan Wayne Elijah Randy Roy Vincent Ralph Eugene Russell Bobby Mason Philip Louis Liam Oliver Lucas
Leo Oscar Harry Charlie Alfie Freddie Archie Theo Toby Max Sam Ben Tom Tim Dan Jim Joe Mike Matt Chris Nick Alex
Andy Tony Steve Dave Rob Bob Greg Jeff Ken Ted Fred Phil Simon Graham Martin Colin Neil Ian Gordon Stuart Craig
Mary Patricia Jennifer Linda Elizabeth Barbara Susan Jessica Sarah Karen Lisa Nancy Betty Margaret Sandra Ashley
Kimberly Emily Donna Michelle Carol Amanda Dorothy Melissa Deborah Stephanie Rebecca Sharon Laura Cynthia Kathleen
Amy Angela Shirley Anna Brenda Pamela Emma Nicole Helen Samantha Katherine Christine Debra Rachel Carolyn Janet
Catherine Maria Heather Diane Ruth Julie Olivia Joyce Virginia Victoria Kelly Lauren Christina Joan Evelyn Judith
Megan Andrea Cheryl Hannah Jacqueline Martha Gloria Teresa Ann Anne Sara Madison Frances Kathryn Janice Jean
Abigail Alice Judy Sophia Denise Amber Doris Marilyn Danielle Beverly Isabella Theresa Diana Natalie Brittany
Charlotte Marie Kayla Alexis Lori Jane Amelia Isla Ava Mia Ella Lily Chloe Zoe Ruby Freya Poppy Daisy Phoebe Lucy
Sophie Holly Kate Katie Ellie Millie Evie Erin Jenny Liz Beth Claire Fiona Gemma Joanne Louise Lynn Wendy Yvonne
Carlos Juan Luis Miguel Jose Pedro Pablo Diego Javier Sofia Lucia Elena Carmen Ana Isabel Pierre Hans Klaus Ivan
Dmitri Olga Natasha Yuki Hiroshi Kenji Akira Marco Giulia Francesca Paolo Lorenzo Matteo Lars Sven Ingrid
`);

const ARABIC_LATIN = words(`
Mohammed Mohamed Muhammad Mohammad Muhammed Mohamad Ahmed Ahmad Ali Omar Umar Othman Uthman Khalid Khaled Hassan
Hasan Hussein Husain Hussain Ibrahim Ismail Yusuf Yousef Youssef Yousif Abdullah Abdallah Abdulrahman Abdelrahman
Abdulaziz Abdelaziz Abdulla Saeed Salem Salim Saleh Salih Mahmoud Mahmood Mustafa Mostafa Tariq Tarek Karim Kareem
Hamza Hamad Hamdan Faisal Fahad Fahd Nasser Nasir Rashid Rashed Majid Majed Waleed Walid Yasser Yasir Yassir
Ziad Zaid Zayed Adel Adil Amr Anas Ayman Bilal Hadi Hamid Hisham Jamal Kamal Khalil Mansour Marwan Mazen Nabil
Nadir Osama Usama Qasim Rami Sami Samir Sultan Talal Tamer Wael Yahya Zakaria Anwar Basel Bassam Faris Fares
Ghassan Haitham Haytham Imad Jaber Jamil Louay Mazin Moataz Muath Muadh Nawaf Nizar Rakan Riyad Saad Saif Sufyan
Taha Tamim Turki Yazan Yazeed Yazid Ziyad Fatima Fatma Aisha Aysha Khadija Khadijah Maryam Mariam Zainab Zaynab
Noura Huda Layla Laila Leila Lina Rania Reem Rima Salma Samira Hanan Hind Eman Jamila Lubna Mona Nadia Nada Najla
Nawal Rasha Rawan Ruba Sahar Samar Shaima Shaimaa Suha Sumaya Yasmin Yasmine Zahra Zeina Dalia Ghada Haifa Heba
Hiba Asma Amira Abeer Afnan Areej Asmaa Bushra Fadwa Hadeel Lujain Manal Maha Nesreen Nisreen Raghad Razan Rehab
Ruqayya Shahd Shatha Shereen Sherin Tasneem Yara
`);

const MALAY = words(`
Siti Nur Noor Nurul Aminah Azman Aziz Azizah Aishah Hafiz Hafizah Haziq Irfan Izzat Faizal Farhan Firdaus Hakim Hidayah
Ikhwan Iskandar Kamarul Khairul Lokman Luqman Mazlan Mohd Muhd Nabila Najib Nazri Rahman Rahim Razak Rosli
Roslan Rosnah Salleh Shafiq Syafiq Syahmi Syazwan Zulkifli Aina Alya Amani Athirah Balqis Damia Farhana Hanis
Husna Izzati Liyana Nadhirah Nazirah Puteri Qistina Sofea Syahirah Wardah Afiqah Amirah Hariz Harith Irsyad
Rayyan Aqil Ariff Arif Hazim Fikri Iqbal Wei Mei Ling Hui Jia Ying
`);

const SOUTH_ASIAN = words(`
Raj Rajesh Ravi Rahul Rohan Arjun Amit Anil Sanjay Suresh Ramesh Vijay Vikram Ajay Deepak Manoj Sunil Krishna
Arun Ashok Gopal Prakash Pradeep Priya Pooja Anjali Neha Divya Kavita Lakshmi Meera Nisha Rekha Sunita Anita
Deepa Geeta Shreya Aditi Ananya Aarav Vivaan Ishaan Saanvi Kavya Siddharth Aryan Imran Asif Kamran Usman Zubair
Ayesha Hira Mahnoor
`);

/** Capitalized first names (Latin script). */
export const FIRST_NAMES: ReadonlySet<string> = new Set([...ENGLISH, ...ARABIC_LATIN, ...MALAY, ...SOUTH_ASIAN]);

/** Arabic script first names that are not also common words (so no نور light, أمل hope, هدى guidance). */
export const ARABIC_FIRST_NAMES: ReadonlySet<string> = new Set(
  words(`
محمد أحمد علي عمر عثمان خالد حسن حسين إبراهيم ابراهيم إسماعيل اسماعيل يوسف عبدالله عبدالرحمن عبدالعزيز سعيد سالم صالح
محمود مصطفى طارق كريم حمزة فيصل فهد ناصر راشد ماجد وليد ياسر زياد زيد عادل أيمن بلال هشام جمال كمال خليل منصور مروان
مازن نبيل أسامة سامي سمير سلطان طلال وائل يحيى زكريا أنور باسل فارس غسان هيثم عماد جابر نواف نزار سعد سيف فاطمة عائشة
خديجة مريم زينب ليلى لينا رانيا ريم سلمى سميرة حنان هند إيمان جميلة منى نادية نجلاء نوال رشا روان سحر شيماء ياسمين
زهراء دعاء غادة هيفاء هبة أسماء أميرة عبير بشرى منال مها نسرين رغد رزان شهد تسنيم يارا سارة
`),
);

/** Capitalized words that often follow a first name but are not surnames. */
export const NOT_SURNAME: ReadonlySet<string> = new Set(
  words(`
Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September
October November December Street St Road Rd Avenue Ave Lane Drive Boulevard Way Bank University College School
Hospital Clinic Center Centre Inc Ltd LLC Corp Corporation Company Co Group Team Department Dept Airport Station Park
Square Hotel Mall Tower Building Foundation Institute Ministry Council Committee Office Store Shop Restaurant Cafe
The And But Or Is Was Has Had Will Can Could Would Should May Might Must Did Does Do Are Were Be Been I Me My We Our
You Your He She It They Their This That These Those If Then So Also Here There When Where What Why How Thanks Thank
Hi Hello Dear Regards Best Cheers Please Yes No Okay OK Ok Sir Madam API App Server Project
`),
);

/** Words that follow "Hi" or "Dear" without being a person. */
export const NOT_GREETING_NAME: ReadonlySet<string> = new Set(
  words(`All Everyone Team Sir Madam Customer Customers Folks Guys There Friend Friends Colleagues Client Support Hiring Manager Recruiter Valued Sir/Madam`),
);

/** Connectors inside longer names: Mohammed bin Salman, Siti binti Abdullah, Ludwig van Beethoven. */
export const NAME_CONNECTORS = ["bin", "binti", "ibn", "bint", "al", "el", "abu", "van", "von", "de", "da", "di", "del", "la", "le", "a/l", "a/p"];
