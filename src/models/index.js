const mongoose = require("mongoose");

const { Schema } = mongoose;

const counterSchema = new Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});
const Counter =
  mongoose.models.Counter ||
  mongoose.model("Counter", counterSchema, "counters");

async function getNextId(name) {
  const doc = await Counter.findByIdAndUpdate(
    name,
    { $inc: { seq: 1 } },
    { new: true, upsert: true },
  );
  return doc.seq;
}

const flexOpts = { strict: false, versionKey: false };

const Admin =
  mongoose.models.Admin ||
  mongoose.model(
    "Admin",
    new Schema(
      {
        id: { type: Number, index: true },
        first_name: String,
        last_name: String,
        mobile: String,
        email: { type: String, index: true },
        password: String,
        role: { type: String, default: "admin" },
        created: Date,
      },
      flexOpts,
    ),
    "admins",
  );

const Agent =
  mongoose.models.Agent ||
  mongoose.model(
    "Agent",
    new Schema(
      {
        id: { type: Number, index: true },
        agent_name: String,
        agent_code: { type: String, index: true },
        agent_mobile: String,
        agent_file: String,
        email: { type: String, index: true },
        address: String,
        password: String,
        device_id: String,
        created: Date,
      },
      flexOpts,
    ),
    "agents",
  );

const AgentPoint =
  mongoose.models.AgentPoint ||
  mongoose.model(
    "AgentPoint",
    new Schema(
      {
        id: Number,
        point: Number,
        per_register: Number,
      },
      flexOpts,
    ),
    "agent_points",
  );

const User =
  mongoose.models.User ||
  mongoose.model(
    "User",
    new Schema(
      {
        user_id: { type: Number, index: true },
        username: String,
        phone: { type: String, index: true },
        verify_otp: String,
        agentcode: { type: String, index: true },
        profile_img: { type: String, default: "customer.png" },
        uniq_id: String,
        email: String,
        notification_status: { type: Number, default: 0 },
        status: { type: Number, default: 0 },
        disabled: { type: Boolean, default: false },
        device_type: { type: String, default: "web" },
        device_id: String,
        created: Date,
        modified: Date,
      },
      flexOpts,
    ),
    "users",
  );

const SellerProfile =
  mongoose.models.SellerProfile ||
  mongoose.model(
    "SellerProfile",
    new Schema(
      {
        profile_id: { type: Number, index: true },
        user_id: { type: Number, index: true },
        username: String,
        phone: String,
        email: String,
        profile_img: String,
        agentcode: String,
        building: String,
        location: String,
        landmark: String,
        district: String,
        state: String,
        city: String,
        pincode: String,
        created: Date,
        modified: Date,
      },
      flexOpts,
    ),
    "seller_profiles",
  );

const District =
  mongoose.models.District ||
  mongoose.model(
    "District",
    new Schema(
      {
        id: { type: Number, index: true },
        district: String,
        created: Date,
      },
      flexOpts,
    ),
    "districts",
  );

const Category =
  mongoose.models.Category ||
  mongoose.model(
    "Category",
    new Schema(
      {
        id: { type: Number, index: true },
        category: String,
        icon: String,
        created: Date,
      },
      flexOpts,
    ),
    "categories",
  );

const Subcategory =
  mongoose.models.Subcategory ||
  mongoose.model(
    "Subcategory",
    new Schema(
      {
        sub_id: { type: Number, index: true },
        category: { type: Number, index: true },
        sub_category: String,
        status: { type: Number, default: 0 },
        created: Date,
      },
      flexOpts,
    ),
    "subcategories",
  );

const Banner =
  mongoose.models.Banner ||
  mongoose.model(
    "Banner",
    new Schema(
      {
        id: { type: Number, index: true },
        banner_image: String,
        created: Date,
      },
      flexOpts,
    ),
    "banners",
  );

const Product =
  mongoose.models.Product ||
  mongoose.model(
    "Product",
    new Schema(
      {
        id: { type: Number, index: true },
        product_name: String,
        unit: String,
        price: String,
        category_id: { type: Number, index: true },
        subcategory_id: { type: Number, default: 0 },
        district: String,
        specification: String,
        product_condition: { type: String, default: "Brand New" },
        description: String,
        search_keyword: String,
        user_id: { type: Number, index: true },
        profile_id: { type: Number, default: 0 },
        status: { type: Number, default: 0, index: true },
        active_status: { type: Number, default: 0, index: true },
        product_available_status: { type: Number, default: 0 },
        stock: { type: Number, default: 0 },
        featured: { type: Number, default: 0, index: true },
        priority: { type: Number, default: 0 },
        owner_deactivated: { type: Number, default: 0 },
        city: String,
        location: String,
        thumb_image: String,
        created: Date,
        modified: Date,
      },
      flexOpts,
    ),
    "products",
  );

const ProductImage =
  mongoose.models.ProductImage ||
  mongoose.model(
    "ProductImage",
    new Schema(
      {
        id: { type: Number, index: true },
        product_id: { type: Number, index: true },
        product_image: String,
        created: Date,
      },
      flexOpts,
    ),
    "product_images",
  );

const Rating =
  mongoose.models.Rating ||
  mongoose.model(
    "Rating",
    new Schema(
      {
        id: { type: Number, index: true },
        product_id: { type: Number, index: true },
        user_id: Number,
        rating: Number,
        review: String,
        created: Date,
      },
      flexOpts,
    ),
    "ratings",
  );

const Wishlist =
  mongoose.models.Wishlist ||
  mongoose.model(
    "Wishlist",
    new Schema(
      {
        id: { type: Number, index: true },
        user_id: { type: Number, index: true },
        product_id: { type: Number, index: true },
        created: Date,
      },
      flexOpts,
    ),
    "wishlists",
  );

const Chat =
  mongoose.models.Chat ||
  mongoose.model(
    "Chat",
    new Schema(
      {
        id: { type: Number, index: true },
        sender_id: { type: Number, index: true },
        product_id: { type: Number, index: true },
        receiver_id: { type: Number, index: true },
        message: String,
        read_status: { type: Number, default: 0 },
        delivered_status: { type: Number, default: 1 },
        created: Date,
        chat_created: Date,
        time: String,
      },
      flexOpts,
    ),
    "chats",
  );

const Notification =
  mongoose.models.Notification ||
  mongoose.model(
    "Notification",
    new Schema(
      {
        id: { type: Number, index: true },
        user_id: { type: Number, index: true },
        sender_id: { type: Number, default: 0 },
        message: String,
        read_status: { type: Number, default: 0 },
        user_type: { type: String, default: "user" },
        product_id: { type: Number, default: 0 },
        created: Date,
      },
      flexOpts,
    ),
    "notifications",
  );

const Video =
  mongoose.models.Video ||
  mongoose.model(
    "Video",
    new Schema(
      {
        id: { type: Number, index: true },
        video_thumbnail: String,
        videolink: String,
        title: String,
        created: Date,
      },
      flexOpts,
    ),
    "videos",
  );

const ReportAbuse =
  mongoose.models.ReportAbuse ||
  mongoose.model(
    "ReportAbuse",
    new Schema(
      {
        report_id: { type: Number, index: true },
        report: String,
        product_id: Number,
        reported_by: Number,
        created: Date,
      },
      flexOpts,
    ),
    "report_abuses",
  );

const ContactUs =
  mongoose.models.ContactUs ||
  mongoose.model(
    "ContactUs",
    new Schema(
      {
        id: { type: Number, index: true },
        user_id: Number,
        title: String,
        email: String,
        description: String,
        created: Date,
      },
      flexOpts,
    ),
    "contact_us",
  );

const AboutUs =
  mongoose.models.AboutUs ||
  mongoose.model(
    "AboutUs",
    new Schema(
      {
        id: Number,
        about_us: String,
        status: Number,
      },
      flexOpts,
    ),
    "about_us",
  );

const PrivacyPolicy =
  mongoose.models.PrivacyPolicy ||
  mongoose.model(
    "PrivacyPolicy",
    new Schema(
      {
        id: Number,
        privacy_policy: String,
      },
      flexOpts,
    ),
    "privacy_policies",
  );

const TermsCondition =
  mongoose.models.TermsCondition ||
  mongoose.model(
    "TermsCondition",
    new Schema(
      {
        id: Number,
        terms_condition: String,
      },
      flexOpts,
    ),
    "terms_conditions",
  );

// Collections migrated from the old SQL tables (product_video, intrest, block)
const flexModel = (name, collection, shape) =>
  mongoose.models[name] ||
  mongoose.model(name, new Schema(shape, flexOpts), collection);
const ProductVideo = flexModel("ProductVideo", "product_videos", {
  id: Number,
  product_id: { type: Number, index: true },
  product_video: String,
  created: Date,
});
const Interest = flexModel("Interest", "interests", {
  id: Number,
  user_id: { type: Number, index: true },
  product_id: { type: Number, index: true },
  created: Date,
});
const Block = flexModel("Block", "blocks", {
  id: Number,
  sender_id: { type: Number, index: true },
  receiver_id: { type: Number, index: true },
  created: Date,
});

module.exports = {
  ProductVideo,
  Interest,
  Block,
  Counter,
  getNextId,
  Admin,
  Agent,
  AgentPoint,
  User,
  SellerProfile,
  District,
  Category,
  Subcategory,
  Banner,
  Product,
  ProductImage,
  Rating,
  Wishlist,
  Chat,
  Notification,
  Video,
  ReportAbuse,
  ContactUs,
  AboutUs,
  PrivacyPolicy,
  TermsCondition,
};
